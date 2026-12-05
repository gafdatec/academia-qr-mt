import { Prisma } from '@alq/database';
import { addDaysIso, type DashboardPeriod, type DashboardSummary, limaInstant } from '@alq/shared';
import type { AccessContext } from '../../common/auth/access-context.js';
import { scopeSql } from '../../common/auth/scope-sql.js';
import {
  chargeNextDueSql,
  chargeOverdueSql,
  enrollmentOnSql,
  hasClassSql,
} from '../../common/sql/class-days.js';
import type { PrismaService } from '../../infra/prisma/prisma.service.js';
import { heatmapFrom, months12, type PeriodRange, periodRange } from './dashboard-period.js';

type Db = PrismaService['client'];

export type Insights = Pick<
  DashboardSummary,
  | 'period'
  | 'kpis'
  | 'incomeByMonth'
  | 'paymentStatus'
  | 'dueSoon'
  | 'attendanceDaily'
  | 'heatmap'
  | 'occupancy'
  | 'movements'
>;

const LIMA = 'America/Lima';
const DUE_SOON_DAYS = 7;
const DUE_SOON_TOP = 10;
const DAILY_DAYS = 30;

/** Bound-parameter site scope on a trusted column written in code. */
const inSite = (ctx: AccessContext, col: string) => scopeSql(ctx, Prisma.raw(col));

const rate = (attended: number, expected: number): number | null =>
  expected > 0 ? Math.round((attended * 1000) / expected) / 10 : null;

const startOf = (date: string) => limaInstant(date, '00:00');

/** Insight blocks of the dashboard (B35) for the caller's scope, computed in parallel. */
export async function computeInsights(
  db: Db,
  ctx: AccessContext,
  date: string,
  period: DashboardPeriod,
): Promise<Omit<Insights, 'kpis'> & { kpis: Omit<Insights['kpis'], 'overdue'> }> {
  const range = periodRange(date, period);
  const months = months12(date);
  const [
    students,
    newStudents,
    daily,
    income,
    incomeByMonth,
    paymentStatus,
    dueSoon,
    heatmap,
    occupancy,
    movements,
  ] = await Promise.all([
    studentsKpi(db, ctx, range),
    newStudentsKpi(db, ctx, range),
    dailySeries(db, ctx, date, range),
    incomeKpi(db, ctx, range),
    incomeMonths(db, ctx, months),
    paymentStatusCounts(db, ctx, date),
    dueSoonList(db, ctx, date),
    heatmapCells(db, ctx, heatmapFrom(date, period), date),
    occupancyRows(db, ctx),
    movementMonths(db, ctx, months),
  ]);

  const sum = (from: string, to: string, key: 'expected' | 'attended') => {
    let n = 0;
    for (const [day, v] of daily) if (day >= from && day <= to) n += v[key];
    return n;
  };
  const attendanceDaily: Insights['attendanceDaily'] = [];
  for (let i = DAILY_DAYS - 1; i >= 0; i--) {
    const day = addDaysIso(date, -i);
    const v = daily.get(day) ?? { expected: 0, attended: 0 };
    attendanceDaily.push({ date: day, ...v, rate: rate(v.attended, v.expected) });
  }
  return {
    period: { key: period, ...range },
    kpis: {
      students,
      attendanceRate: {
        value: rate(sum(range.from, range.to, 'attended'), sum(range.from, range.to, 'expected')),
        previous: rate(
          sum(range.previousFrom, range.previousTo, 'attended'),
          sum(range.previousFrom, range.previousTo, 'expected'),
        ),
      },
      income,
      newStudents,
    },
    incomeByMonth,
    paymentStatus,
    dueSoon,
    attendanceDaily,
    heatmap,
    occupancy,
    movements,
  };
}

/** Students alive at the end of `to` vs the end of `previousTo`. */
async function studentsKpi(
  db: Db,
  ctx: AccessContext,
  r: PeriodRange,
): Promise<Insights['kpis']['students']> {
  const alive = (to: string) => Prisma.sql`count(*) FILTER (WHERE s.enrollment_date <= ${to}::date
    AND (s.left_at IS NULL OR s.left_at >= ${startOf(addDaysIso(to, 1))}))::int`;
  const rows = await db.$queryRaw<{ value: number; previous: number }[]>`
    SELECT ${alive(r.to)} AS value, ${alive(r.previousTo)} AS previous
    FROM students s WHERE ${inSite(ctx, 's.site_id')}`;
  return { value: rows[0]?.value ?? 0, previous: rows[0]?.previous ?? 0 };
}

async function newStudentsKpi(
  db: Db,
  ctx: AccessContext,
  r: PeriodRange,
): Promise<Insights['kpis']['newStudents']> {
  const rows = await db.$queryRaw<{ value: number; previous: number }[]>`
    SELECT count(*) FILTER (WHERE s.enrollment_date BETWEEN ${r.from}::date AND ${r.to}::date)::int AS value,
           count(*) FILTER (WHERE s.enrollment_date BETWEEN ${r.previousFrom}::date AND ${r.previousTo}::date)::int AS previous
    FROM students s WHERE ${inSite(ctx, 's.site_id')}`;
  return { value: rows[0]?.value ?? 0, previous: rows[0]?.previous ?? 0 };
}

/**
 * Expected and attended (present + late) pairs per Lima day over the current range, the
 * previous one and the 30-day series. Days without classes are absent from the map.
 */
async function dailySeries(
  db: Db,
  ctx: AccessContext,
  date: string,
  r: PeriodRange,
): Promise<Map<string, { expected: number; attended: number }>> {
  const first = [r.previousFrom, addDaysIso(date, -(DAILY_DAYS - 1))].sort()[0] ?? r.previousFrom;
  const rows = await db.$queryRaw<{ day: string; expected: number; attended: number }[]>`
    WITH days AS (
      SELECT gs::date AS day FROM generate_series(${first}::date, ${date}::date, interval '1 day') gs
    ), pairs AS (
      SELECT DISTINCT d.day, e.student_id, e.group_id
      FROM days d
      JOIN enrollments e ON ${enrollmentOnSql(Prisma.raw('d.day'))}
      JOIN groups gr ON gr.id = e.group_id
      JOIN students s ON s.id = e.student_id
      WHERE ${inSite(ctx, 'gr.site_id')} AND gr.deleted_at IS NULL AND s.deleted_at IS NULL
        AND ${hasClassSql(Prisma.raw('e.group_id'), Prisma.raw('d.day'))}
    )
    SELECT to_char(p.day, 'YYYY-MM-DD') AS day, count(*)::int AS expected,
           count(*) FILTER (WHERE EXISTS (
             SELECT 1 FROM attendances a
             WHERE a.student_id = p.student_id AND a.group_id = p.group_id
               AND a.session_date = p.day AND a.status IN ('PRESENT', 'LATE')))::int AS attended
    FROM pairs p GROUP BY p.day`;
  return new Map(rows.map((x) => [x.day, { expected: x.expected, attended: x.attended }]));
}

async function incomeKpi(
  db: Db,
  ctx: AccessContext,
  r: PeriodRange,
): Promise<Insights['kpis']['income']> {
  const part = (from: string, to: string) => Prisma.sql`
    coalesce(sum(p.amount) FILTER (WHERE p.paid_at >= ${startOf(from)}
      AND p.paid_at < ${startOf(addDaysIso(to, 1))}), 0)::numeric(12, 2)::text`;
  const rows = await db.$queryRaw<{ value: string; previous: string }[]>`
    SELECT ${part(r.from, r.to)} AS value, ${part(r.previousFrom, r.previousTo)} AS previous
    FROM payments p
    WHERE ${inSite(ctx, 'p.site_id')} AND p.status = 'VALID'
      AND p.paid_at >= ${startOf(r.previousFrom)} AND p.paid_at < ${startOf(addDaysIso(r.to, 1))}`;
  return { value: rows[0]?.value ?? '0.00', previous: rows[0]?.previous ?? '0.00' };
}

/** First day of the month after the last of `months` (exclusive upper bound). */
const afterLast = (months: string[]): string =>
  addDaysIso(`${months[months.length - 1]}-01`, 32)
    .slice(0, 7)
    .concat('-01');

async function incomeMonths(
  db: Db,
  ctx: AccessContext,
  months: string[],
): Promise<Insights['incomeByMonth']> {
  const from = `${months[0]}-01`;
  const until = afterLast(months);
  const [billed, collected] = await Promise.all([
    db.$queryRaw<{ month: string; amount: string }[]>`
      SELECT to_char(c.due_date, 'YYYY-MM') AS month,
             sum(c.amount - c.discount)::numeric(12, 2)::text AS amount
      FROM charges c
      WHERE ${inSite(ctx, 'c.site_id')} AND c.status <> 'CANCELLED'
        AND c.due_date >= ${from}::date AND c.due_date < ${until}::date
      GROUP BY 1`,
    db.$queryRaw<{ month: string; amount: string }[]>`
      SELECT to_char((p.paid_at AT TIME ZONE ${LIMA})::date, 'YYYY-MM') AS month,
             sum(p.amount)::numeric(12, 2)::text AS amount
      FROM payments p
      WHERE ${inSite(ctx, 'p.site_id')} AND p.status = 'VALID'
        AND p.paid_at >= ${startOf(from)} AND p.paid_at < ${startOf(until)}
      GROUP BY 1`,
  ]);
  const b = new Map(billed.map((x) => [x.month, x.amount]));
  const c = new Map(collected.map((x) => [x.month, x.amount]));
  return months.map((month) => ({
    month,
    billed: b.get(month) ?? '0.00',
    collected: c.get(month) ?? '0.00',
  }));
}

/** Snapshot of ACTIVE students: overdue / due within 7 days / up to date. */
async function paymentStatusCounts(
  db: Db,
  ctx: AccessContext,
  date: string,
): Promise<Insights['paymentStatus']> {
  const soon = addDaysIso(date, DUE_SOON_DAYS);
  const rows = await db.$queryRaw<{ overdue: number; due_soon: number; up_to_date: number }[]>`
    SELECT count(*) FILTER (WHERE x.od)::int AS overdue,
           count(*) FILTER (WHERE NOT x.od AND x.ds)::int AS due_soon,
           count(*) FILTER (WHERE NOT x.od AND NOT x.ds)::int AS up_to_date
    FROM (
      SELECT EXISTS (
               SELECT 1 FROM charges c JOIN sites cs ON cs.id = c.site_id
               WHERE c.student_id = s.id AND ${chargeOverdueSql(date)}) AS od,
             EXISTS (
               SELECT 1 FROM charges c
               WHERE c.student_id = s.id AND c.status IN ('PENDING', 'PARTIALLY_PAID')
                 AND ${chargeNextDueSql} <= ${soon}::date) AS ds
      FROM students s
      WHERE ${inSite(ctx, 's.site_id')} AND s.status = 'ACTIVE' AND s.deleted_at IS NULL
    ) x`;
  const r = rows[0];
  return { upToDate: r?.up_to_date ?? 0, dueSoon: r?.due_soon ?? 0, overdue: r?.overdue ?? 0 };
}

async function dueSoonList(db: Db, ctx: AccessContext, date: string): Promise<Insights['dueSoon']> {
  const soon = addDaysIso(date, DUE_SOON_DAYS);
  const rows = await db.$queryRaw<(Insights['dueSoon']['items'][number] & { total: number })[]>`
    SELECT c.id AS "chargeId", s.id AS "studentId", s.first_name || ' ' || s.last_name AS "fullName",
           si.name AS "siteName", c.description AS description,
           to_char(${chargeNextDueSql}, 'YYYY-MM-DD') AS "dueDate",
           (c.amount - c.discount - c.amount_paid)::numeric(12, 2)::text AS balance,
           (count(*) OVER ())::int AS total
    FROM charges c JOIN sites cs ON cs.id = c.site_id JOIN students s ON s.id = c.student_id
         JOIN sites si ON si.id = s.site_id
    WHERE ${inSite(ctx, 'c.site_id')} AND s.deleted_at IS NULL
      AND c.status IN ('PENDING', 'PARTIALLY_PAID') AND NOT (${chargeOverdueSql(date)})
      AND ${chargeNextDueSql} <= ${soon}::date
    ORDER BY ${chargeNextDueSql}, s.last_name, s.first_name, c.id
    LIMIT ${DUE_SOON_TOP}`;
  return {
    total: rows[0]?.total ?? 0,
    items: rows.map(({ total: _total, ...item }) => item),
  };
}

async function heatmapCells(
  db: Db,
  ctx: AccessContext,
  from: string,
  to: string,
): Promise<Insights['heatmap']> {
  return db.$queryRaw<Insights['heatmap']>`
    SELECT extract(isodow FROM a.session_date)::int AS weekday,
           extract(hour FROM a.checked_in_at AT TIME ZONE ${LIMA})::int AS hour,
           count(*)::int AS count
    FROM attendances a JOIN students s ON s.id = a.student_id
    WHERE ${inSite(ctx, 'a.site_id')} AND s.deleted_at IS NULL
      AND a.status IN ('PRESENT', 'LATE')
      AND a.session_date BETWEEN ${from}::date AND ${to}::date
    GROUP BY 1, 2 ORDER BY 1, 2`;
}

async function occupancyRows(db: Db, ctx: AccessContext): Promise<Insights['occupancy']> {
  return db.$queryRaw<Insights['occupancy']>`
    SELECT x."groupId", x.name, x."siteName", x.capacity, x.enrolled,
           CASE WHEN x.capacity > 0 THEN round(x.enrolled * 100.0 / x.capacity, 1)::float8 END AS rate
    FROM (
      SELECT gr.id AS "groupId", gr.name AS name, si.name AS "siteName", gr.capacity AS capacity,
             (SELECT count(*) FROM enrollments e JOIN students s ON s.id = e.student_id
               WHERE e.group_id = gr.id AND e.status = 'ACTIVE' AND s.deleted_at IS NULL)::int AS enrolled
      FROM groups gr JOIN sites si ON si.id = gr.site_id
      WHERE ${inSite(ctx, 'gr.site_id')} AND gr.status = 'ACTIVE' AND gr.deleted_at IS NULL
    ) x
    ORDER BY rate DESC NULLS LAST, x.name, x."groupId"`;
}

async function movementMonths(
  db: Db,
  ctx: AccessContext,
  months: string[],
): Promise<Insights['movements']> {
  const from = `${months[0]}-01`;
  const until = afterLast(months);
  const [joined, left] = await Promise.all([
    db.$queryRaw<{ month: string; n: number }[]>`
      SELECT to_char(s.enrollment_date, 'YYYY-MM') AS month, count(*)::int AS n
      FROM students s
      WHERE ${inSite(ctx, 's.site_id')}
        AND s.enrollment_date >= ${from}::date AND s.enrollment_date < ${until}::date
      GROUP BY 1`,
    db.$queryRaw<{ month: string; n: number }[]>`
      SELECT to_char((s.left_at AT TIME ZONE ${LIMA})::date, 'YYYY-MM') AS month, count(*)::int AS n
      FROM students s
      WHERE ${inSite(ctx, 's.site_id')}
        AND s.left_at >= ${startOf(from)} AND s.left_at < ${startOf(until)}
      GROUP BY 1`,
  ]);
  const j = new Map(joined.map((x) => [x.month, x.n]));
  const l = new Map(left.map((x) => [x.month, x.n]));
  return months.map((month) => ({ month, joined: j.get(month) ?? 0, left: l.get(month) ?? 0 }));
}
