import {
  centsToMoney,
  DEBT_REMINDER_BULK_MAX,
  type DebtReminderBulkResultDto,
  type DebtReminderPreviewDto,
  type DebtReminderResultDto,
  limaClock,
} from '@alq/shared';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  type AccessContext,
  requireActiveSite,
  scopeWhere,
} from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { Clock } from '../../infra/clock/clock.js';
import { MailService } from '../../infra/mail/mail.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { emailRecipient, inAppUserIds, noticeGuardians } from '../people/notice-recipients.js';
import { studentNotFound, type Tx } from '../people/people.db.js';
import { cents } from './billing.db.js';

interface OverdueItem {
  description: string;
  due_date: string;
  amount: string;
}

interface SiteStudent {
  id: string;
  total: string;
}

type Outcome = 'QUEUED' | 'ALREADY_SENT' | 'NO_RECIPIENT' | 'NO_DEBT';

const TEMPLATE = 'PAYMENT_OVERDUE' as const;
/** One email per student and Lima day, whoever presses the button. */
const keyOf = (studentId: string, today: string) => `debt-reminder:${studentId}:${today}`;

/**
 * B13 debt reminders by email (client feedback of 16-nov-2026), always sent by hand: one student
 * or every student of the active site with overdue money. The email goes to the primary guardian
 * (same recipient rule as the attendance email) through the outbox, at most one per student and
 * day; the guardians with a portal account also get the in-app notice. Uses the same overdue
 * rule as everything else (`charge_next_due` / `charge_overdue_amount`: with a payment plan,
 * only the parts already due).
 */
@Injectable()
export class DebtRemindersService {
  private readonly logger = new Logger(DebtRemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly clock: Clock,
  ) {}

  private today(): string {
    return limaClock(this.clock.now()).date;
  }

  private assertEnabled(): void {
    if (this.mail.isEnabled(TEMPLATE)) return;
    throw new AppException(HttpStatus.CONFLICT, 'EMAIL_TEMPLATE_DISABLED', {
      detail: 'Debt reminder emails are switched off (EMAIL_ENABLED_TEMPLATES).',
    });
  }

  async sendOne(
    ctx: AccessContext,
    studentId: string,
    meta: RequestMeta,
  ): Promise<DebtReminderResultDto> {
    this.assertEnabled();
    const student = await this.prisma.client.student.findFirst({
      where: { AND: [{ id: studentId }, scopeWhere(ctx)], deletedAt: null },
      select: { id: true, siteId: true },
    });
    if (!student) throw studentNotFound();
    const today = this.today();
    const out = await this.prisma.client.$transaction(async (tx) => {
      const sent = await this.queue(tx, studentId, today);
      if (sent.outcome === 'NO_DEBT') {
        throw new AppException(HttpStatus.CONFLICT, 'NO_OVERDUE_DEBT', {
          detail: 'The student has no overdue payments.',
        });
      }
      if (sent.outcome === 'NO_RECIPIENT') {
        throw new AppException(HttpStatus.CONFLICT, 'GUARDIAN_WITHOUT_EMAIL', {
          detail: 'The student has no guardian that receives notices.',
        });
      }
      if (sent.outcome === 'QUEUED') {
        await this.audit.record(
          tx,
          { userId: ctx.userId, role: ctx.role },
          {
            action: 'DEBT_REMINDER_SENT',
            entity: 'student',
            entityId: studentId,
            siteId: student.siteId,
            // Never the address: ids and amounts only.
            after: { overdueAmount: sent.total, charges: sent.items },
          },
          meta,
        );
      }
      return { studentId, outcome: sent.outcome, overdueAmount: sent.total };
    });
    if (out.outcome === 'QUEUED') this.mail.kick();
    return out;
  }

  /** What "Enviar a todos los morosos" would do at the active site (nothing is written). */
  async preview(ctx: AccessContext): Promise<DebtReminderPreviewDto> {
    const siteId = requireActiveSite(ctx);
    const today = this.today();
    const db = this.prisma.client;
    const students = await this.overdueStudents(siteId, today);
    const ids = students.map((s) => s.id);
    const [sent, reachable] = await Promise.all([
      db.emailOutbox.count({
        where: { idempotencyKey: { in: ids.map((id) => keyOf(id, today)) } },
      }),
      db.student.count({
        where: {
          id: { in: ids },
          guardians: { some: { receivesNotifications: true, guardian: { deletedAt: null } } },
        },
      }),
    ]);
    const withoutRecipient = ids.length - reachable;
    return {
      overdueStudents: ids.length,
      alreadySentToday: sent,
      withoutRecipient,
      toSend: Math.max(0, Math.min(ids.length, DEBT_REMINDER_BULK_MAX) - sent - withoutRecipient),
      emailEnabled: this.mail.isEnabled(TEMPLATE),
      provider: this.mail.providerName,
    };
  }

  /** One short transaction per student: a failure never stops the rest. */
  async sendAll(ctx: AccessContext, meta: RequestMeta): Promise<DebtReminderBulkResultDto> {
    this.assertEnabled();
    const siteId = requireActiveSite(ctx);
    const today = this.today();
    const students = (await this.overdueStudents(siteId, today)).slice(0, DEBT_REMINDER_BULK_MAX);
    const result = { queued: 0, alreadySent: 0, withoutRecipient: 0 };
    let failures = 0;
    for (const s of students) {
      try {
        const sent = await this.prisma.client.$transaction((tx) => this.queue(tx, s.id, today));
        if (sent.outcome === 'QUEUED') result.queued++;
        else if (sent.outcome === 'ALREADY_SENT') result.alreadySent++;
        else if (sent.outcome === 'NO_RECIPIENT') result.withoutRecipient++;
      } catch (error) {
        failures++;
        this.logger.error(
          `debt reminder failed (${error instanceof Error ? error.name : 'unknown'})`,
        );
      }
    }
    await this.audit.recordSafe(
      { userId: ctx.userId, role: ctx.role },
      {
        action: 'DEBT_REMINDER_SENT',
        entity: 'site',
        entityId: siteId,
        siteId,
        after: { ...result, failures, students: students.length, date: today },
      },
      meta,
    );
    if (result.queued > 0) this.mail.kick();
    return result;
  }

  /** Live students of the site with overdue money today (largest debt first). */
  private overdueStudents(siteId: string, today: string): Promise<SiteStudent[]> {
    return this.prisma.client.$queryRaw<SiteStudent[]>`
      SELECT s.id, sum(x.overdue)::numeric(12, 2)::text AS total
      FROM students s
      JOIN sites st ON st.id = s.site_id
      JOIN LATERAL (
        SELECT charge_overdue_amount(c.id, c.amount - c.discount, c.amount_paid, c.due_date,
                 ${today}::date - st.payment_grace_days) AS overdue
        FROM charges c
        WHERE c.student_id = s.id AND c.status IN ('PENDING', 'PARTIALLY_PAID')
      ) x ON x.overdue > 0
      WHERE s.site_id = ${siteId}::uuid AND s.deleted_at IS NULL
      GROUP BY s.id
      ORDER BY sum(x.overdue) DESC, s.id`;
  }

  /** Outbox row + in-app notices for one student, in the caller's transaction. */
  private async queue(
    tx: Tx,
    studentId: string,
    today: string,
  ): Promise<{ outcome: Outcome; total: string; items: number }> {
    const student = await tx.student.findUniqueOrThrow({
      where: { id: studentId },
      select: {
        firstName: true,
        lastName: true,
        siteId: true,
        site: { select: { name: true, phone: true, paymentGraceDays: true } },
      },
    });
    const items = await tx.$queryRaw<OverdueItem[]>`
      SELECT x.description, x.due_date::text AS due_date, x.amount::numeric(12, 2)::text AS amount
      FROM (
        SELECT c.description, c.id,
               charge_next_due(c.id, c.amount - c.discount, c.amount_paid, c.due_date) AS due_date,
               charge_overdue_amount(c.id, c.amount - c.discount, c.amount_paid, c.due_date,
                 ${today}::date - ${student.site.paymentGraceDays}::int) AS amount
        FROM charges c
        WHERE c.student_id = ${studentId}::uuid AND c.status IN ('PENDING', 'PARTIALLY_PAID')
      ) x
      WHERE x.amount > 0
      ORDER BY x.due_date, x.id
      LIMIT 30`;
    const totalCents = items.reduce((sum, i) => sum + cents(i.amount), 0);
    const total = centsToMoney(totalCents);
    if (items.length === 0) return { outcome: 'NO_DEBT', total, items: 0 };
    const guardians = await noticeGuardians(tx, studentId);
    const to = emailRecipient(guardians);
    if (!to) return { outcome: 'NO_RECIPIENT', total, items: items.length };
    const { count } = await tx.emailOutbox.createMany({
      data: [
        {
          template: TEMPLATE,
          toEmail: to.email,
          toName: `${to.firstName} ${to.lastName}`.slice(0, 160),
          subject: `Pago pendiente – ${student.site.name}`.slice(0, 200),
          payload: {
            guardianFirstName: to.firstName,
            studentFirstName: student.firstName,
            studentLastName: student.lastName,
            siteName: student.site.name,
            sitePhone: student.site.phone,
            totalOverdue: total,
            items: items.map((i) => ({
              description: i.description,
              dueDate: i.due_date,
              amount: i.amount,
            })),
          },
          idempotencyKey: keyOf(studentId, today),
          siteId: student.siteId,
          relatedEntity: 'student',
          relatedId: studentId,
        },
      ],
      skipDuplicates: true,
    });
    if (count === 0) return { outcome: 'ALREADY_SENT', total, items: items.length };
    const userIds = inAppUserIds(guardians);
    if (userIds.length > 0) {
      await tx.notification.createMany({
        data: userIds.map((userId) => ({
          userId,
          siteId: student.siteId,
          type: 'PAYMENT_OVERDUE' as const,
          title: 'Pago pendiente',
          body: `${student.firstName} ${student.lastName} tiene pagos vencidos por S/ ${total}.`,
          data: { studentId },
          dedupeKey: `${keyOf(studentId, today)}:${userId}`,
        })),
        skipDuplicates: true,
      });
    }
    return { outcome: 'QUEUED', total, items: items.length };
  }
}
