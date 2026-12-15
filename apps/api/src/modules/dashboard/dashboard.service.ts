import { Prisma } from '@alq/database';
import {
  addDaysIso,
  DASHBOARD_MAX_DAYS_BACK,
  type DashboardPeriod,
  type DashboardSummary,
  limaClock,
  limaInstant,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import { scopeKey, scopeSql } from '../../common/auth/scope-sql.js';
import { AppException } from '../../common/errors/app.exception.js';
import {
  chargeOverdueAmountSql,
  chargeOverdueSql,
  enrollmentOnSql,
  hasClassSql,
} from '../../common/sql/class-days.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { academyKey } from '../../infra/redis/academy-key.js';
import { RedisService } from '../../infra/redis/redis.service.js';
import { computeInsights } from './dashboard-insights.js';

const TTL_SECONDS = 120;
const TOP = 5;

/**
 * `GET /dashboard?date` (B12, ARQUITECTURA §9): numbers of the caller's site scope for one
 * Lima business date (today by default, up to 366 days back). Cached 2 min in Redis
 * (`a:{academy}:dash:v2:{scope}:{date}:{period}`: numbers and the 5 largest debtors' names only); Redis failures go
 * straight to Postgres.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly clock: Clock,
  ) {}

  async summary(
    ctx: AccessContext,
    requested?: string,
    period: DashboardPeriod = '30d',
  ): Promise<DashboardSummary> {
    const today = limaClock(this.clock.now()).date;
    const date = requested ?? today;
    if (date > today || date < addDaysIso(today, -DASHBOARD_MAX_DAYS_BACK)) {
      throw new AppException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', {
        detail: 'The request contains invalid fields.',
        errors: [
          {
            path: 'date',
            message: `must be between ${DASHBOARD_MAX_DAYS_BACK} days ago and today`,
          },
        ],
      });
    }
    const key = academyKey(`dash:v2:${scopeKey(ctx)}:${date}:${period}`);
    const cached = await this.read(key);
    if (cached) return cached;
    const summary = await this.compute(ctx, date, period);
    await this.write(key, summary);
    return summary;
  }

  private async compute(
    ctx: AccessContext,
    date: string,
    period: DashboardPeriod,
  ): Promise<DashboardSummary> {
    const db = this.prisma.client;
    const day = Prisma.sql`${date}::date`;
    const inSite = (col: string) => scopeSql(ctx, Prisma.raw(col));
    const [counts, week, debt, top, income, insights] = await Promise.all([
      db.$queryRaw<{ present: number; late: number; expected: number; active: number }[]>`
        SELECT
          (SELECT count(*) FROM attendances a JOIN students s ON s.id = a.student_id
            WHERE ${inSite('a.site_id')} AND a.session_date = ${day} AND a.status = 'PRESENT'
              AND s.deleted_at IS NULL)::int AS present,
          (SELECT count(*) FROM attendances a JOIN students s ON s.id = a.student_id
            WHERE ${inSite('a.site_id')} AND a.session_date = ${day} AND a.status = 'LATE'
              AND s.deleted_at IS NULL)::int AS late,
          (SELECT count(*) FROM (
             SELECT DISTINCT e.student_id, e.group_id
             FROM enrollments e JOIN groups gr ON gr.id = e.group_id
                  JOIN students s ON s.id = e.student_id
             WHERE ${inSite('gr.site_id')} AND gr.deleted_at IS NULL AND s.deleted_at IS NULL
               AND ${enrollmentOnSql(day)} AND ${hasClassSql(Prisma.raw('e.group_id'), day)}
           ) x)::int AS expected,
          (SELECT count(*) FROM students s
            WHERE ${inSite('s.site_id')} AND s.deleted_at IS NULL
              AND s.status = 'ACTIVE')::int AS active`,
      db.$queryRaw<{ date: string; count: number }[]>`
        SELECT to_char(d, 'YYYY-MM-DD') AS date,
               (SELECT count(*) FROM attendances a JOIN students s ON s.id = a.student_id
                 WHERE ${inSite('a.site_id')} AND a.session_date = d::date
                   AND a.status IN ('PRESENT', 'LATE') AND s.deleted_at IS NULL)::int AS count
        FROM generate_series(${addDaysIso(date, -6)}::date, ${day}, interval '1 day') AS d
        ORDER BY d`,
      db.$queryRaw<{ students: number; amount: string }[]>`
        SELECT count(DISTINCT c.student_id)::int AS students,
               coalesce(sum(${chargeOverdueAmountSql(date)}), 0)::numeric(12, 2)::text AS amount
        FROM charges c JOIN sites cs ON cs.id = c.site_id JOIN students s ON s.id = c.student_id
        WHERE ${inSite('c.site_id')} AND s.deleted_at IS NULL AND ${chargeOverdueSql(date)}`,
      db.$queryRaw<DashboardSummary['overdueTop']>`
        SELECT s.id AS "studentId", s.first_name || ' ' || s.last_name AS "fullName",
               si.name AS "siteName", count(*)::int AS charges,
               sum(${chargeOverdueAmountSql(date)})::numeric(12, 2)::text AS amount
        FROM charges c JOIN sites cs ON cs.id = c.site_id JOIN students s ON s.id = c.student_id
             JOIN sites si ON si.id = s.site_id
        WHERE ${inSite('c.site_id')} AND s.deleted_at IS NULL AND ${chargeOverdueSql(date)}
        GROUP BY s.id, si.name
        ORDER BY sum(${chargeOverdueAmountSql(date)}) DESC, s.last_name, s.first_name, s.id
        LIMIT ${TOP}`,
      db.$queryRaw<{ amount: string; payments: number }[]>`
        SELECT coalesce(sum(p.amount), 0)::numeric(12, 2)::text AS amount, count(*)::int AS payments
        FROM payments p
        WHERE ${inSite('p.site_id')} AND p.status = 'VALID'
          AND p.paid_at >= ${limaInstant(`${date.slice(0, 7)}-01`, '00:00')}
          AND p.paid_at < ${limaInstant(addDaysIso(date, 1), '00:00')}`,
      computeInsights(db, ctx, date, period),
    ]);
    const c = counts[0];
    const overdue = { students: debt[0]?.students ?? 0, amount: debt[0]?.amount ?? '0.00' };
    return {
      date,
      attendanceToday: { present: c?.present ?? 0, late: c?.late ?? 0, expected: c?.expected ?? 0 },
      activeStudents: c?.active ?? 0,
      overdue,
      monthIncome: { amount: income[0]?.amount ?? '0.00', payments: income[0]?.payments ?? 0 },
      week,
      overdueTop: top,
      ...insights,
      kpis: {
        ...insights.kpis,
        overdue: { value: overdue.amount, students: overdue.students, previous: null },
      },
    };
  }

  private async read(key: string): Promise<DashboardSummary | null> {
    try {
      const raw = await this.redis.client.get(key);
      return raw ? (JSON.parse(raw) as DashboardSummary) : null;
    } catch {
      return null;
    }
  }

  private async write(key: string, value: DashboardSummary): Promise<void> {
    try {
      await this.redis.client.set(key, JSON.stringify(value), 'EX', TTL_SECONDS);
    } catch {
      // Redis is a cache: Postgres stays the source of truth.
    }
  }
}
