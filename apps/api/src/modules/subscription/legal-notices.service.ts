import type { Prisma } from '@alq/database';
import { currentLegalTemplate, LEGAL_PAGE_PATHS, LegalRenderError } from '@alq/shared';
import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { Clock } from '../../infra/clock/clock.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { MailService } from '../../infra/mail/mail.service.js';
import { academyName } from '../../infra/prisma/academy-name.js';
import { academyUrl } from '../../infra/prisma/academy-url.js';
import { DeploymentAcademy } from '../../infra/prisma/deployment-academy.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { LegalDocumentsService } from './legal-documents.service.js';
import { syncLegalPublications } from './legal-publications.js';

type Tx = Prisma.TransactionClient;

interface Recipient {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
}

/**
 * B18 · versions of the legal documents in this installation. At boot and from `/cron/reminders`
 * it records the versions in force (`legal_publications`); when a NEW version of the privacy
 * policy is in force it queues one email per guardian (`LEGAL_PRIVACY_UPDATE`, user 22-nov-2026).
 * Each version is claimed once inside the transaction that queues its emails, so two runs never
 * send twice. Without the academy data the policy is not public yet: the notice waits.
 */
@Injectable()
export class LegalNotices implements OnApplicationBootstrap {
  private readonly logger = new Logger(LegalNotices.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly mail: MailService,
    private readonly documents: LegalDocumentsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly deployment: DeploymentAcademy,
  ) {}

  /** Never stops the boot: the cron records the versions on its next run. */
  async onApplicationBootstrap(): Promise<void> {
    // B41: in a pool the daily `reminders` job records them academy by academy.
    if (this.config.TENANCY_MODE === 'pool') return;
    try {
      // B39: outside a request → the deployment academy.
      await this.deployment.run(() => this.sync(this.documents.today()));
    } catch {
      this.logger.warn('could not record the legal document versions at boot');
    }
  }

  sync(today: string): Promise<number> {
    return syncLegalPublications(
      this.prisma.client,
      this.documents.catalog,
      today,
      this.clock.now(),
    );
  }

  /** `/cron/reminders`: number of privacy-policy emails queued. */
  async run(today: string): Promise<number> {
    await this.sync(today);
    const db = this.prisma.client;
    const pending = await db.legalPublication.findMany({
      where: { documentId: 'privacy', familiesNotifiedAt: null },
      select: { version: true },
    });
    if (pending.length === 0) return 0;
    const profile = await this.documents.profile(db);
    if (!profile) return 0;
    const current = currentLegalTemplate(this.documents.catalog, 'privacy', today);
    try {
      this.documents.render('privacy', profile, current);
    } catch (error) {
      if (!(error instanceof LegalRenderError)) throw error;
      this.logger.warn('privacy policy cannot be rendered yet: families not told');
      return 0;
    }
    const enabled = this.mail.isEnabled('LEGAL_PRIVACY_UPDATE');
    const list = this.documents.catalog.privacy;
    const at = list.indexOf(current);
    let queued = 0;
    for (const { version } of pending) {
      // Older versions replaced before being told are closed with 0: families get the newest.
      // A version this code does not know (a newer deploy) is left to the code that knows it.
      const index = list.findIndex((t) => t.version === version);
      if (index < 0 || index > at) continue;
      const send = enabled && index === at;
      queued += await db.$transaction(async (tx) => {
        const to = send ? await this.recipients(tx) : [];
        const claimed = await tx.legalPublication.updateMany({
          where: { documentId: 'privacy', version, familiesNotifiedAt: null },
          data: { familiesNotifiedAt: this.clock.now(), familiesNotified: to.length },
        });
        if (claimed.count === 0 || to.length === 0) return 0;
        await this.queue(tx, to, current);
        return to.length;
      });
    }
    if (queued > 0) {
      this.logger.log(`privacy policy ${current.version}: ${queued} email(s) to guardians`);
      this.mail.kick();
    }
    return queued;
  }

  /** Live guardians with an email and at least one student kept by the academy (one per email). */
  private async recipients(tx: Tx): Promise<Recipient[]> {
    const rows = await tx.guardian.findMany({
      where: {
        deletedAt: null,
        email: { not: '' },
        students: { some: { student: { deletedAt: null } } },
      },
      orderBy: { id: 'asc' },
      select: { id: true, firstName: true, lastName: true, email: true },
    });
    const seen = new Set<string>();
    return rows.filter((r) => {
      const key = r.email.trim().toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  private async queue(
    tx: Tx,
    to: Recipient[],
    t: ReturnType<typeof currentLegalTemplate>,
  ): Promise<void> {
    const privacyUrl = new URL(LEGAL_PAGE_PATHS.privacy, academyUrl(this.config)).href;
    const subject = `${academyName(this.config)} actualizó su política de privacidad`.slice(0, 200);
    await tx.emailOutbox.createMany({
      data: to.map((g) => ({
        template: 'LEGAL_PRIVACY_UPDATE' as const,
        toEmail: g.email,
        toName: `${g.firstName} ${g.lastName}`.slice(0, 160),
        subject,
        payload: {
          guardianFirstName: g.firstName.slice(0, 120),
          academyName: academyName(this.config).slice(0, 120),
          version: t.version,
          effectiveFrom: t.effectiveFrom,
          changes: [...t.changes],
          privacyUrl,
        },
        idempotencyKey: `legal-privacy:${t.version}:${g.id}`,
        relatedEntity: 'guardian',
        relatedId: g.id,
      })),
      skipDuplicates: true,
    });
  }
}
