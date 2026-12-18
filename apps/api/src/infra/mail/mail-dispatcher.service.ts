import { currentAcademyScope, requireAcademyId } from '@alq/database';
import { EmailPayloadError, renderEmail } from '@alq/email';
import {
  DEFAULT_ACADEMY_COLOR,
  EMAIL_QUOTA_EXEMPT,
  type EmailDispatchResultDto,
  type EmailTemplateName,
} from '@alq/shared';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { AcademyDirectory, type ResolvedAcademy } from '../prisma/academy-directory.service.js';
import { academyName } from '../prisma/academy-name.js';
import { academyUrl } from '../prisma/academy-url.js';
import { DeploymentAcademy } from '../prisma/deployment-academy.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { academySender } from './academy-sender.js';
import { readEmailQuota } from './email-quota.js';
import {
  MAIL_PROVIDER,
  type MailProvider,
  MailSendError,
  type MailSender,
} from './mail-provider.js';
import {
  type ClaimedEmail,
  cancelDisabled,
  cancelOverQuota,
  claim,
  failAbandoned,
  markFailed,
  markRetry,
  markSent,
} from './outbox.db.js';

export const DISPATCH_BATCH = 50;
const POLL_MS = 30_000;
/** B41, pool: academies served per round (one batch each), so none waits for a big one. */
const SWEEP_ACADEMIES = 100;

/** What the current academy allows and who its emails come from. */
interface AcademyMail {
  enabled: boolean;
  canReply: boolean;
  sender?: MailSender;
  /** F40: color of the academy (pool); absent = the brand of the installation. */
  primaryColor?: string | null;
}

const emptyResult = (): EmailDispatchResultDto => ({
  claimed: 0,
  sent: 0,
  retried: 0,
  failed: 0,
  cancelled: 0,
});

/**
 * Delivers `email_outbox` (ARQUITECTURA §7.4): right after the business commit (`kick()`), every
 * 30 s in the API process, and from the cron sweeper `POST /cron/email`. Rows are claimed with
 * SKIP LOCKED, so any number of dispatchers can run at once. Retries with backoff up to
 * `max_attempts`, then FAILED (the support view can retry them).
 * B41 · in a pool every batch runs in the scope of one academy: right after a commit for the
 * academy of that request, and every 30 s (and from the cron) for each academy with due emails.
 */
@Injectable()
export class MailDispatcher implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MailDispatcher.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | null = null;
  private again = false;
  /** Pool: academies whose request queued something, and whether the 30 s round is due. */
  private readonly waiting = new Map<string, ResolvedAcademy>();
  private sweepDue = false;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(MAIL_PROVIDER) private readonly provider: MailProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly deployment: DeploymentAcademy,
    private readonly directory: AcademyDirectory,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.MAIL_AUTO_DISPATCH) return;
    this.timer = setInterval(() => this.poll(), POLL_MS);
    this.timer.unref();
    this.poll();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  /** Called after a commit that queued emails: sends in the background, never throws. */
  kick(): void {
    if (this.config.TENANCY_MODE === 'pool') {
      const { academyId: id, slug, name } = currentAcademyScope() ?? {};
      // Without an identity (it never happens in a request) the next 30 s round sends it.
      if (id && slug && name) this.waiting.set(id, { id, slug, name });
    }
    this.start();
  }

  private poll(): void {
    this.sweepDue = true;
    this.start();
  }

  private start(): void {
    if (!this.config.MAIL_AUTO_DISPATCH || this.stopped) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          // B39: background work → the academy of the rows, never the scope of the request
          // that happened to kick it.
          if (this.config.TENANCY_MODE === 'pool') await this.poolRound();
          else await this.deployment.run(() => this.drain(5));
        } while (this.again && !this.stopped);
      } catch (error) {
        this.logger.error(`background email dispatch failed (${describe(error)})`);
      } finally {
        this.running = null;
      }
    })();
  }

  private async poolRound(): Promise<void> {
    const now = [...this.waiting.values()];
    this.waiting.clear();
    for (const academy of now) await this.drainAcademy(academy, 2);
    if (!this.sweepDue) return;
    this.sweepDue = false;
    await this.sweep();
  }

  /**
   * B41 · pool: rounds of one batch per academy with due emails, until nothing is due, a round
   * gets nothing done or the time is over. Also `POST /cron/email` without `X-Academy`.
   */
  async sweep(deadline = Date.now() + 25_000): Promise<EmailDispatchResultDto> {
    const total = emptyResult();
    while (Date.now() < deadline && !this.stopped) {
      const before = JSON.stringify(total);
      for (const academy of await this.directory.withDueEmail(SWEEP_ACADEMIES)) {
        if (Date.now() >= deadline || this.stopped) break;
        add(total, await this.drainAcademy(academy, 1));
      }
      if (JSON.stringify(total) === before) break;
    }
    return total;
  }

  /** One academy of the pool; its failure never stops the others. */
  private async drainAcademy(
    academy: ResolvedAcademy,
    maxBatches: number,
  ): Promise<EmailDispatchResultDto> {
    try {
      return await this.directory.run(academy, () => this.drain(maxBatches));
    } catch (error) {
      this.logger.error(`email dispatch failed for academy ${academy.id} (${describe(error)})`);
      return emptyResult();
    }
  }

  /** Sends due emails in batches until none are left or `maxBatches` is reached. */
  async drain(maxBatches: number, deadline = Date.now() + 25_000): Promise<EmailDispatchResultDto> {
    const total = emptyResult();
    for (let i = 0; i < maxBatches && Date.now() < deadline && !this.stopped; i++) {
      const out = await this.dispatch(DISPATCH_BATCH);
      add(total, out);
      if (out.claimed < DISPATCH_BATCH) break;
    }
    return total;
  }

  /**
   * One batch. `only` limits every step to the given outbox ids (tests: the e2e files share
   * one database and run in parallel).
   */
  async dispatch(
    limit = DISPATCH_BATCH,
    only: readonly string[] | null = null,
  ): Promise<EmailDispatchResultDto> {
    const db = this.prisma.client;
    const academy = await this.academyMail();
    // B41: emails switched off for this academy = no template enabled (what is queued: CANCELLED).
    let enabled: readonly EmailTemplateName[] = academy.enabled
      ? this.config.EMAIL_ENABLED_TEMPLATES
      : [];
    const out = emptyResult();
    out.cancelled = await cancelDisabled(db, enabled, only);
    out.failed += await failAbandoned(db, only);
    if (enabled.length === 0) return out;
    if (await this.overQuota()) {
      out.cancelled += await cancelOverQuota(db, EMAIL_QUOTA_EXEMPT, only);
      const exempt: readonly string[] = EMAIL_QUOTA_EXEMPT;
      enabled = enabled.filter((template) => exempt.includes(template));
    }
    const rows = await claim(db, enabled, limit, only);
    out.claimed = rows.length;
    for (const row of rows) {
      const result = await this.deliver(row, academy);
      out[result]++;
    }
    return out;
  }

  /**
   * B42 · pool: the plan has no emails left this month. Checked once per batch, so an academy can
   * go over by less than one batch.
   */
  private async overQuota(): Promise<boolean> {
    if (this.config.TENANCY_MODE !== 'pool') return false;
    const quota = await readEmailQuota(this.prisma.client, new Date());
    return quota.used >= quota.limit;
  }

  /** Dedicated: the settings of the installation. Pool: the row of the current academy. */
  private async academyMail(): Promise<AcademyMail> {
    if (this.config.TENANCY_MODE !== 'pool') {
      return { enabled: true, canReply: Boolean(this.config.MAIL_REPLY_TO) };
    }
    const row = await this.prisma.client.academy.findUniqueOrThrow({
      where: { id: requireAcademyId() },
      select: {
        slug: true,
        name: true,
        replyTo: true,
        emailsEnabled: true,
        primaryColor: true,
      },
    });
    const sender = academySender(this.config, row);
    return {
      enabled: row.emailsEnabled,
      canReply: Boolean(sender?.replyTo),
      sender,
      primaryColor: row.primaryColor ?? DEFAULT_ACADEMY_COLOR,
    };
  }

  private async deliver(
    row: ClaimedEmail,
    academy: AcademyMail,
  ): Promise<'sent' | 'retried' | 'failed'> {
    const db = this.prisma.client;
    try {
      const rendered = await renderEmail(row.template, row.payload, {
        appUrl: academyUrl(this.config),
        // B21: with a Reply-To the footer invites to reply (it reaches the academy).
        canReply: academy.canReply,
        academyName: academyName(this.config),
        primaryColor: academy.primaryColor,
      });
      const { messageId } = await this.provider.send({
        outboxId: row.id,
        template: row.template,
        to: { email: row.to_email, name: row.to_name },
        subject: row.subject,
        html: rendered.html,
        text: rendered.text,
        sender: academy.sender,
      });
      await markSent(db, row, messageId);
      return 'sent';
    } catch (error) {
      const { reason, permanent } = classify(error);
      // Ids only: no address, subject or payload in the logs.
      this.logger.warn(`email ${row.id} (${row.template}) attempt ${row.attempts}: ${reason}`);
      if (permanent || row.attempts >= row.max_attempts) {
        await markFailed(db, row, reason);
        return 'failed';
      }
      await markRetry(db, row, reason);
      return 'retried';
    }
  }
}

function add(total: EmailDispatchResultDto, out: EmailDispatchResultDto): void {
  for (const key of Object.keys(total) as (keyof EmailDispatchResultDto)[]) total[key] += out[key];
}

function classify(error: unknown): { reason: string; permanent: boolean } {
  if (error instanceof MailSendError) return { reason: error.reason, permanent: error.permanent };
  if (error instanceof EmailPayloadError) {
    return { reason: `PAYLOAD_INVALID: ${error.fields.join(', ')}`.slice(0, 300), permanent: true };
  }
  return { reason: `ERROR ${describe(error)}`, permanent: false };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown';
}
