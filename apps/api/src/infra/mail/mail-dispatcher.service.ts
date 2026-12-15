import { EmailPayloadError, renderEmail } from '@alq/email';
import type { EmailDispatchResultDto } from '@alq/shared';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { academyUrl } from '../prisma/academy-url.js';
import { DeploymentAcademy } from '../prisma/deployment-academy.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MAIL_PROVIDER, type MailProvider, MailSendError } from './mail-provider.js';
import {
  type ClaimedEmail,
  cancelDisabled,
  claim,
  failAbandoned,
  markFailed,
  markRetry,
  markSent,
} from './outbox.db.js';

export const DISPATCH_BATCH = 50;
const POLL_MS = 30_000;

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
 */
@Injectable()
export class MailDispatcher implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MailDispatcher.name);
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | null = null;
  private again = false;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(MAIL_PROVIDER) private readonly provider: MailProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly deployment: DeploymentAcademy,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.MAIL_AUTO_DISPATCH) return;
    this.timer = setInterval(() => this.kick(), POLL_MS);
    this.timer.unref();
    this.kick();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  /** Called after a commit that queued emails: sends in the background, never throws. */
  kick(): void {
    if (!this.config.MAIL_AUTO_DISPATCH || this.stopped) return;
    // B40: no deployment academy in a pool; emails leave with POST /cron/email per academy (B41).
    if (this.config.TENANCY_MODE === 'pool') return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          // B39: background work → the deployment academy, never the scope of the request
          // that happened to kick it (B41: one pass per academy).
          await this.deployment.run(() => this.drain(5));
        } while (this.again && !this.stopped);
      } catch (error) {
        this.logger.error(`background email dispatch failed (${describe(error)})`);
      } finally {
        this.running = null;
      }
    })();
  }

  /** Sends due emails in batches until none are left or `maxBatches` is reached. */
  async drain(maxBatches: number, deadline = Date.now() + 25_000): Promise<EmailDispatchResultDto> {
    const total = emptyResult();
    for (let i = 0; i < maxBatches && Date.now() < deadline && !this.stopped; i++) {
      const out = await this.dispatch(DISPATCH_BATCH);
      for (const key of Object.keys(total) as (keyof EmailDispatchResultDto)[]) {
        total[key] += out[key];
      }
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
    const enabled = this.config.EMAIL_ENABLED_TEMPLATES;
    const out = emptyResult();
    out.cancelled = await cancelDisabled(db, enabled, only);
    out.failed += await failAbandoned(db, only);
    if (enabled.length === 0) return out;
    const rows = await claim(db, enabled, limit, only);
    out.claimed = rows.length;
    for (const row of rows) {
      const result = await this.deliver(row);
      out[result]++;
    }
    return out;
  }

  private async deliver(row: ClaimedEmail): Promise<'sent' | 'retried' | 'failed'> {
    const db = this.prisma.client;
    try {
      const rendered = await renderEmail(row.template, row.payload, {
        appUrl: academyUrl(this.config),
        // B21: with a Reply-To the footer invites to reply (it reaches the academy).
        canReply: Boolean(this.config.MAIL_REPLY_TO),
      });
      const { messageId } = await this.provider.send({
        outboxId: row.id,
        template: row.template,
        to: { email: row.to_email, name: row.to_name },
        subject: row.subject,
        html: rendered.html,
        text: rendered.text,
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
