import { Prisma } from '@alq/database';
import {
  type DebtorDto,
  type DebtorListQuery,
  type DebtorPageDto,
  limaClock,
  whatsappPhone,
} from '@alq/shared';
import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

interface DebtorRow {
  id: string;
  first_name: string;
  last_name: string;
  site_id: string;
  overdue: string;
  charges: number;
  oldest: string;
  reminders: number;
  last_at: Date | null;
  g_first: string | null;
  g_last: string | null;
  g_phone: string | null;
}

/** Sites of the request: the active one, the SITE_ADMIN's or every site (null). */
function siteFilter(ctx: AccessContext): string[] | null {
  if (ctx.activeSiteId) return [ctx.activeSiteId];
  if (ctx.role === 'SITE_ADMIN') return ctx.siteIds;
  return null;
}

/**
 * B37 · `GET /debtors`: live students with overdue money in the request scope, largest debt
 * first, with their default WhatsApp recipient (the guardian of the email reminder) and the
 * reminder counter of their overdue charges. The phone never leaves the API: only whether it
 * can receive WhatsApp.
 */
@Injectable()
export class DebtorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async list(ctx: AccessContext, query: DebtorListQuery): Promise<DebtorPageDto> {
    const today = limaClock(this.clock.now()).date;
    const sites = siteFilter(ctx);
    const scope = sites === null ? Prisma.sql`TRUE` : Prisma.sql`s.site_id = ANY(${sites}::uuid[])`;
    const debtors = Prisma.sql`
      SELECT s.id, s.first_name, s.last_name, s.site_id,
             sum(x.overdue)::numeric(12, 2) AS overdue, count(*)::int AS charges,
             min(x.due)::text AS oldest, sum(x.reminders)::int AS reminders,
             max(x.last_at) AS last_at
      FROM students s
      JOIN sites st ON st.id = s.site_id
      JOIN LATERAL (
        SELECT c.id,
               charge_overdue_amount(c.id, c.amount - c.discount, c.amount_paid, c.due_date,
                 ${today}::date - st.payment_grace_days) AS overdue,
               charge_next_due(c.id, c.amount - c.discount, c.amount_paid, c.due_date) AS due,
               r.n AS reminders, r.last_at
        FROM charges c
        CROSS JOIN LATERAL (
          SELECT count(*) AS n, max(cr.created_at) AS last_at
          FROM charge_reminders cr WHERE cr.charge_id = c.id
        ) r
        WHERE c.student_id = s.id AND c.status IN ('PENDING', 'PARTIALLY_PAID')
      ) x ON x.overdue > 0
      WHERE s.deleted_at IS NULL AND s.anonymized_at IS NULL AND ${scope}
      GROUP BY s.id`;
    const db = this.prisma.client;
    const [totals] = await db.$queryRaw<Array<{ total: number; sum: string | null }>>`
      SELECT count(*)::int AS total, sum(d.overdue)::numeric(14, 2)::text AS sum
      FROM (${debtors}) d`;
    const rows = await db.$queryRaw<DebtorRow[]>`
      SELECT d.id, d.first_name, d.last_name, d.site_id, d.overdue::text AS overdue, d.charges,
             d.oldest, d.reminders, d.last_at,
             g.first_name AS g_first, g.last_name AS g_last, g.phone AS g_phone
      FROM (${debtors}) d
      LEFT JOIN LATERAL (
        SELECT gu.first_name, gu.last_name, gu.phone
        FROM student_guardians sg
        JOIN guardians gu ON gu.id = sg.guardian_id
        WHERE sg.student_id = d.id AND sg.receives_notifications
          AND gu.deleted_at IS NULL AND gu.anonymized_at IS NULL
        ORDER BY sg.is_primary DESC, sg.created_at, sg.guardian_id
        LIMIT 1
      ) g ON TRUE
      ORDER BY d.overdue DESC, d.id
      LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`;
    return {
      items: rows.map(toDebtor),
      page: query.page,
      pageSize: query.pageSize,
      total: totals?.total ?? 0,
      totalOverdue: totals?.sum ?? '0.00',
    };
  }
}

function toDebtor(r: DebtorRow): DebtorDto {
  return {
    studentId: r.id,
    firstName: r.first_name,
    lastName: r.last_name,
    siteId: r.site_id,
    overdueAmount: r.overdue,
    overdueCharges: r.charges,
    oldestDueDate: r.oldest,
    guardianName: r.g_first ? `${r.g_first} ${r.g_last ?? ''}`.trim() : null,
    hasWhatsapp: whatsappPhone(r.g_phone) !== null,
    reminderCount: r.reminders,
    lastReminderAt: r.last_at?.toISOString() ?? null,
  };
}
