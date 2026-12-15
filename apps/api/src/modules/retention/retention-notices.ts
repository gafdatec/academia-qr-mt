import { legalDate, RETENTION_POLICY } from '@alq/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { MailService } from '../../infra/mail/mail.service.js';
import { academyName } from '../../infra/prisma/academy-name.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { Cutoffs, Tx } from './retention.db.js';

/**
 * B19 · the SYSTEM_ADMIN is told 30 days ahead (user, 23-nov-2026): students who reach the
 * notice window are marked (`purge_notice_at`) and every SYSTEM_ADMIN gets one in-app notice
 * and, when `RETENTION_NOTICE` is enabled, one email with the count and the date. A student is
 * never anonymized without a notice at least 30 days old, so the first run after the deploy
 * announces the backlog and anonymizes it 30 days later. Counts only, never names.
 */
@Injectable()
export class RetentionNotices {
  private readonly logger = new Logger(RetentionNotices.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Students that would be announced now. */
  async pending(cut: Cutoffs): Promise<number> {
    const rows = await this.prisma.client.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM students
       WHERE anonymized_at IS NULL AND purge_notice_at IS NULL
         AND left_at < ${cut.noticeLeftBefore}::timestamptz`;
    return rows[0]?.n ?? 0;
  }

  /** Marks the students and queues the messages in one transaction. */
  async run(cut: Cutoffs): Promise<{ noticed: number; messages: number }> {
    const enabled = this.mail.isEnabled('RETENTION_NOTICE');
    const result = await this.prisma.client.$transaction(async (tx) => {
      const noticed = await tx.$executeRaw`
        UPDATE students SET purge_notice_at = ${cut.now}::timestamptz
         WHERE anonymized_at IS NULL AND purge_notice_at IS NULL
           AND left_at < ${cut.noticeLeftBefore}::timestamptz`;
      if (noticed === 0) return { noticed, messages: 0 };
      return { noticed, messages: await this.queue(tx, cut, noticed, enabled) };
    });
    if (result.noticed > 0) {
      this.logger.log(`retention: ${result.noticed} student(s) announced`);
      if (enabled) this.mail.kick();
    }
    return result;
  }

  private async queue(tx: Tx, cut: Cutoffs, students: number, email: boolean): Promise<number> {
    const admins = await tx.user.findMany({
      where: { role: 'SYSTEM_ADMIN', status: 'ACTIVE', deletedAt: null },
      orderBy: { id: 'asc' },
      select: { id: true, firstName: true, lastName: true, email: true },
    });
    const on = cut.dates.anonymizeOn;
    const one = students === 1;
    const body =
      `${one ? '1 alumno que dejó la academia cumplirá' : `${students} alumnos que dejaron la academia cumplirán`} ` +
      `${RETENTION_POLICY.studentYears} años desde su baja. El ${legalDate(on)} se anonimizarán sus datos ` +
      'personales y los de sus apoderados sin otros hijos en la academia (Ley 29733). ' +
      'Mira quiénes son en «Datos por anonimizar». Si alguno regresa, reactívalo antes de esa fecha.';
    const { count } = await tx.notification.createMany({
      data: admins.map((a) => ({
        userId: a.id,
        siteId: null,
        type: 'SYSTEM' as const,
        title: 'Datos por anonimizar',
        body: body.slice(0, 1000),
        data: { retention: true, students, anonymizeOn: on },
        dedupeKey: `retention-notice:${cut.today}:${a.id}`,
      })),
      skipDuplicates: true,
    });
    if (!email) return count;
    const to = admins.filter((a) => a.email);
    const mails = await tx.emailOutbox.createMany({
      data: to.map((a) => ({
        template: 'RETENTION_NOTICE' as const,
        toEmail: a.email ?? '',
        toName: `${a.firstName} ${a.lastName}`.slice(0, 160),
        subject: `${academyName(this.config)}: datos por anonimizar el ${legalDate(on)}`.slice(
          0,
          200,
        ),
        payload: {
          firstName: a.firstName.slice(0, 120),
          academyName: academyName(this.config).slice(0, 120),
          students,
          anonymizeOn: on,
          studentYears: RETENTION_POLICY.studentYears,
          paymentYears: RETENTION_POLICY.paymentYears,
        },
        idempotencyKey: `retention-notice:${cut.today}:${a.id}`,
        relatedEntity: 'user',
        relatedId: a.id,
      })),
      skipDuplicates: true,
    });
    return count + mails.count;
  }
}
