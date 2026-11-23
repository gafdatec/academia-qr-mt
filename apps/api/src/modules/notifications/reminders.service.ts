import { Prisma } from '@alq/database';
import { limaClock, type RemindersRunResultDto } from '@alq/shared';
import { Injectable, Logger } from '@nestjs/common';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { ddmmyyyy } from '../billing/family-notices.js';
import { LegalNotices } from '../subscription/legal-notices.service.js';
import { SubscriptionNotices } from '../subscription/subscription-notices.js';

const NEXT_DUE = Prisma.sql`charge_next_due(c.id, c.amount - c.discount, c.amount_paid, c.due_date)`;

interface ChargeNoticeRow {
  charge_id: string;
  student_id: string;
  site_id: string;
  first_name: string;
  last_name: string;
  description: string;
  due: string;
  due_date: string;
  user_id: string;
  week: number;
  /** B13: the charge has a payment plan (`due_date`/`due` are those of its next part). */
  planned: boolean;
}

interface SiteSummaryRow {
  site_id: string;
  site_name: string;
  overdue: number;
  overdue_amount: string;
  due_soon: number;
}

/**
 * Daily fee reminders (`POST /cron/reminders`, 08:00 Lima), in-app only (B11: emails for
 * reminders are off to save sends). Guardians with a live portal account (links with
 * `receivesNotifications`) get "Cuota por vencer" once, N days before (site
 * `dueSoonReminderDays`, 0 = off), and "Cuota vencida" the first overdue day and then every 7
 * days. Each SITE_ADMIN gets one summary per site and day. Idempotent (`dedupe_key`).
 */
@Injectable()
export class RemindersService {
  private readonly logger = new Logger(RemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly subscription: SubscriptionNotices,
    private readonly legal: LegalNotices,
  ) {}

  async run(): Promise<RemindersRunResultDto> {
    const today = limaClock(this.clock.now()).date;
    const dueSoon = await this.charges('due-soon', today);
    const overdue = await this.charges('overdue', today);
    const siteSummaries = await this.summaries(today);
    // B17: plan notices for the SYSTEM_ADMIN (expiry, grace, 90 % / 100 % of the limit).
    const subscriptionNotices = await this.subscription.run(today);
    // B18: a new version of the privacy policy is told to the guardians once.
    const privacyNotices = await this.legal.run(today);
    return { today, dueSoon, overdue, siteSummaries, subscriptionNotices, privacyNotices };
  }

  private async charges(kind: 'due-soon' | 'overdue', today: string): Promise<number> {
    const db = this.prisma.client;
    // Open charges of live students at live sites, with each guardian's live portal user.
    // overdue: oldest money owed (due date, or the next unpaid part of a plan) + grace < today;
    // week = whole weeks since the first overdue day.
    const rows = await db.$queryRaw<ChargeNoticeRow[]>`
      SELECT x.charge_id, x.student_id, x.site_id, x.first_name, x.last_name, x.description,
             x.due, x.due_date::text AS due_date, x.user_id, x.planned,
             CASE WHEN ${kind}::text = 'overdue'
                  THEN ((${today}::date - (x.due_date + x.grace + 1)) / 7)::int
                  ELSE 0 END AS week
        FROM (
          SELECT c.id AS charge_id, c.student_id, c.site_id, s.first_name, s.last_name,
                 c.description, u.id AS user_id, st.payment_grace_days AS grace,
                 st.due_soon_reminder_days AS soon_days,
                 EXISTS (SELECT 1 FROM charge_installments i WHERE i.charge_id = c.id) AS planned,
                 charge_next_due(c.id, c.amount - c.discount, c.amount_paid, c.due_date) AS due_date,
                 -- money due up to the next date (overdue: up to the grace cut-off)
                 charge_overdue_amount(c.id, c.amount - c.discount, c.amount_paid, c.due_date,
                   CASE WHEN ${kind}::text = 'overdue' THEN ${today}::date - st.payment_grace_days
                        ELSE charge_next_due(c.id, c.amount - c.discount, c.amount_paid, c.due_date) + 1
                   END)::numeric(12, 2)::text AS due
            FROM charges c
            JOIN students s ON s.id = c.student_id AND s.deleted_at IS NULL
            JOIN sites st ON st.id = c.site_id AND st.deleted_at IS NULL
            JOIN student_guardians sg ON sg.student_id = s.id AND sg.receives_notifications
            JOIN guardians g ON g.id = sg.guardian_id AND g.deleted_at IS NULL
            JOIN users u ON u.id = g.user_id AND u.deleted_at IS NULL AND u.status = 'ACTIVE'
           WHERE c.status IN ('PENDING', 'PARTIALLY_PAID')
             AND (c.amount - c.discount - c.amount_paid) > 0
        ) x
       WHERE CASE WHEN ${kind}::text = 'overdue'
                  THEN x.due_date + x.grace < ${today}::date
                  ELSE x.soon_days > 0
                   AND x.due_date >= ${today}::date
                   AND x.due_date <= ${today}::date + x.soon_days END
       ORDER BY x.due_date, x.charge_id`;
    if (rows.length === 0) return 0;
    const data = rows.map((r) => {
      const student = `${r.first_name} ${r.last_name}`;
      const soon = kind === 'due-soon';
      const part = r.planned ? `${r.due_date}:` : '';
      return {
        userId: r.user_id,
        siteId: r.site_id,
        type: soon ? ('PAYMENT_DUE_SOON' as const) : ('PAYMENT_OVERDUE' as const),
        title: soon ? 'Cuota por vencer' : 'Cuota vencida',
        body: (soon
          ? `La cuota «${r.description}» de ${student} (S/ ${r.due}) vence el ${ddmmyyyy(r.due_date)}.`
          : `La cuota «${r.description}» de ${student} venció el ${ddmmyyyy(r.due_date)}. ` +
            `Saldo pendiente: S/ ${r.due}.`
        ).slice(0, 1000),
        data: { chargeId: r.charge_id, studentId: r.student_id },
        // B13: each part of a payment plan is reminded on its own (its date is in the key).
        dedupeKey: soon
          ? `due-soon:${r.charge_id}:${part}${r.user_id}`
          : `overdue:${r.charge_id}:${part}w${r.week}:${r.user_id}`,
      };
    });
    const { count } = await db.notification.createMany({ data, skipDuplicates: true });
    if (count > 0) this.logger.log(`${kind} reminders: ${count} notification(s)`);
    return count;
  }

  /** One in-app summary per site admin, site and day (only when something is due). */
  private async summaries(today: string): Promise<number> {
    const db = this.prisma.client;
    const sites = await db.$queryRaw<SiteSummaryRow[]>`
      SELECT st.id AS site_id, st.name AS site_name,
             count(*) FILTER (WHERE ${NEXT_DUE} + st.payment_grace_days < ${today}::date)::int AS overdue,
             coalesce(sum(charge_overdue_amount(c.id, c.amount - c.discount, c.amount_paid,
               c.due_date, ${today}::date - st.payment_grace_days)), 0)
               ::numeric(12, 2)::text AS overdue_amount,
             count(*) FILTER (WHERE st.due_soon_reminder_days > 0 AND ${NEXT_DUE} >= ${today}::date
               AND ${NEXT_DUE} <= ${today}::date + st.due_soon_reminder_days)::int AS due_soon
        FROM charges c
        JOIN students s ON s.id = c.student_id AND s.deleted_at IS NULL
        JOIN sites st ON st.id = c.site_id AND st.deleted_at IS NULL
       WHERE c.status IN ('PENDING', 'PARTIALLY_PAID')
         AND (c.amount - c.discount - c.amount_paid) > 0
       GROUP BY st.id, st.name`;
    const active = sites.filter((s) => s.overdue > 0 || s.due_soon > 0);
    if (active.length === 0) return 0;
    const admins = await db.userSite.findMany({
      where: {
        siteId: { in: active.map((s) => s.site_id) },
        user: { role: 'SITE_ADMIN', status: 'ACTIVE', deletedAt: null },
      },
      select: { userId: true, siteId: true },
    });
    const bySite = new Map(active.map((s) => [s.site_id, s]));
    const data = admins.flatMap((a) => {
      const s = bySite.get(a.siteId);
      if (!s) return [];
      return [
        {
          userId: a.userId,
          siteId: a.siteId,
          type: 'PAYMENT_OVERDUE' as const,
          title: 'Resumen de cuotas',
          body:
            `${s.site_name}: ${s.overdue} cuota(s) vencida(s) por S/ ${s.overdue_amount} y ` +
            `${s.due_soon} por vencer (${ddmmyyyy(today)}).`,
          data: { summary: true, date: today, overdue: s.overdue, dueSoon: s.due_soon },
          dedupeKey: `site-summary:${a.siteId}:${today}:${a.userId}`,
        },
      ];
    });
    if (data.length === 0) return 0;
    const { count } = await db.notification.createMany({ data, skipDuplicates: true });
    return count;
  }
}
