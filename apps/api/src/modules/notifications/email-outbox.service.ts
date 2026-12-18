import {
  addDaysIso,
  type EmailOutboxItemDto,
  type EmailOutboxListQuery,
  type EmailStatsDto,
  type EmailStatusName,
  type EmailTemplateName,
  limaClock,
  limaInstant,
  type Page,
} from '@alq/shared';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { Clock } from '../../infra/clock/clock.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { readEmailQuota } from '../../infra/mail/email-quota.js';
import { MailService } from '../../infra/mail/mail.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';

/** `rosa.quispe@gmail.com` → `ro***@gmail.com` (support view, logs). */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  return `${email.slice(0, Math.min(2, at))}***${email.slice(at)}`;
}

const SELECT = {
  id: true,
  template: true,
  status: true,
  toEmail: true,
  subject: true,
  attempts: true,
  maxAttempts: true,
  lastError: true,
  siteId: true,
  relatedEntity: true,
  relatedId: true,
  nextAttemptAt: true,
  sentAt: true,
  createdAt: true,
} as const;

type OutboxRow = {
  id: string;
  template: string;
  status: string;
  toEmail: string;
  subject: string;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  siteId: string | null;
  relatedEntity: string | null;
  relatedId: string | null;
  nextAttemptAt: Date;
  sentAt: Date | null;
  createdAt: Date;
};

function toItem(r: OutboxRow): EmailOutboxItemDto {
  return {
    id: r.id,
    template: r.template as EmailTemplateName,
    status: r.status as EmailStatusName,
    toEmail: maskEmail(r.toEmail),
    subject: r.subject,
    attempts: r.attempts,
    maxAttempts: r.maxAttempts,
    lastError: r.lastError,
    siteId: r.siteId,
    relatedEntity: r.relatedEntity,
    relatedId: r.relatedId,
    nextAttemptAt: r.nextAttemptAt.toISOString(),
    sentAt: r.sentAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  };
}

/**
 * Support view of the email outbox (SYSTEM_ADMIN): what was sent, what failed and why, and a
 * manual retry of FAILED emails. Never returns the payload (it holds personal data and, for
 * PASSWORD_RESET, a reset link).
 */
@Injectable()
export class EmailOutboxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async list(query: EmailOutboxListQuery): Promise<Page<EmailOutboxItemDto>> {
    const db = this.prisma.client;
    const createdAt = {
      ...(query.from ? { gte: limaInstant(query.from, '00:00') } : {}),
      ...(query.to ? { lt: limaInstant(addDaysIso(query.to, 1), '00:00') } : {}),
    };
    const where = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.template ? { template: query.template } : {}),
      ...(query.siteId ? { siteId: query.siteId } : {}),
      ...(query.from || query.to ? { createdAt } : {}),
    };
    const [rows, total] = await Promise.all([
      db.emailOutbox.findMany({
        where,
        select: SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      db.emailOutbox.count({ where }),
    ]);
    return {
      items: rows.map(toItem),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /** Sends counted by Lima day and month: informative, to size the mail provider plan. */
  async stats(): Promise<EmailStatsDto> {
    const db = this.prisma.client;
    const today = limaClock(this.clock.now()).date;
    const dayStart = limaInstant(today, '00:00');
    const monthStart = limaInstant(`${today.slice(0, 8)}01`, '00:00');
    const [sentToday, sentThisMonth, pending, failed] = await Promise.all([
      db.emailOutbox.count({ where: { status: 'SENT', sentAt: { gte: dayStart } } }),
      db.emailOutbox.count({ where: { status: 'SENT', sentAt: { gte: monthStart } } }),
      db.emailOutbox.count({ where: { status: { in: ['PENDING', 'PROCESSING'] } } }),
      db.emailOutbox.count({ where: { status: 'FAILED' } }),
    ]);
    const pool = this.config.TENANCY_MODE === 'pool';
    const quota = pool ? await readEmailQuota(db, this.clock.now()) : null;
    return {
      today,
      sentToday,
      sentThisMonth,
      monthlyQuota: quota?.limit ?? null,
      pending,
      failed,
      enabledTemplates: this.mail.enabledTemplates,
      provider: this.mail.providerName,
    };
  }

  /**
   * FAILED → PENDING with a fresh attempt budget, audited. Password reset emails are never
   * retried (the link expired; the user asks for a new one) and disabled templates neither.
   */
  async retry(ctx: AccessContext, id: string, meta: RequestMeta): Promise<EmailOutboxItemDto> {
    const db = this.prisma.client;
    const row = await db.emailOutbox.findUnique({
      where: { id },
      select: { id: true, status: true, template: true, siteId: true, attempts: true },
    });
    if (!row) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Email not found.' });
    }
    const template = row.template as EmailTemplateName;
    if (
      row.status !== 'FAILED' ||
      template === 'PASSWORD_RESET' ||
      !this.mail.isEnabled(template)
    ) {
      throw new AppException(HttpStatus.CONFLICT, 'EMAIL_NOT_RETRYABLE', {
        detail: 'Only failed emails of enabled templates can be retried (never password resets).',
      });
    }
    await db.$transaction(async (tx) => {
      const { count } = await tx.emailOutbox.updateMany({
        where: { id, status: 'FAILED' },
        data: { status: 'PENDING', attempts: 0, nextAttemptAt: new Date(), lastError: null },
      });
      if (count === 0) {
        throw new AppException(HttpStatus.CONFLICT, 'EMAIL_NOT_RETRYABLE', {
          detail: 'The email changed meanwhile.',
        });
      }
      await this.audit.record(
        tx,
        { userId: ctx.userId, role: ctx.role },
        {
          action: 'UPDATE',
          entity: 'email_outbox',
          entityId: id,
          siteId: row.siteId,
          before: { status: 'FAILED', attempts: row.attempts },
          after: { status: 'PENDING', retried: true, template },
        },
        meta,
      );
    });
    this.mail.kick();
    return toItem(await db.emailOutbox.findUniqueOrThrow({ where: { id }, select: SELECT }));
  }
}
