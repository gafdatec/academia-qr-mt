import { Prisma } from '@alq/database';
import {
  centsToMoney,
  discountCents,
  moneyToCents,
  periodOf,
  type StudentsReportQuery,
} from '@alq/shared';
import { scopeSql } from '../../common/auth/scope-sql.js';
import {
  chargeNextDueSql,
  chargeOverdueAmountSql,
  chargeOverdueSql,
} from '../../common/sql/class-days.js';
import type { Cell, Workbook } from '../../infra/export/table.js';
import { FETCH_LIMIT, isoDay, type ReportContext } from './report-context.js';
import {
  ACCOUNT_STATUS,
  ENROLLMENT_STATUS,
  label,
  PRIMARY_GUARDIAN,
  personName,
  STUDENT_STATUS,
} from './report-labels.js';

interface Row {
  studentId: string;
  site: string;
  lastName: string;
  firstName: string;
  document: string;
  birthDate: Date;
  status: string;
  guardian: string | null;
  phone: string | null;
  groupName: string | null;
  startDate: Date | null;
  enrollmentStatus: string | null;
  plan: string | null;
  planAmount: string | null;
  billingMode: string | null;
  dueDay: number | null;
  discountAmount: string | null;
  discountPercent: number | null;
  anchor: Date | null;
  periodsIssued: number | null;
  /** B13: a UNIFORM charge without a live delivery / last live delivery / leave in force. */
  uniformPending: boolean;
  uniformOn: Date | null;
  leaveUntil: Date | null;
}

interface Debt {
  studentId: string;
  overdueAmount: string | null;
  nextDue: Date | null;
  dueSoon: boolean;
}

const COLUMNS = [
  { header: 'Local', type: 'text', width: 18 },
  { header: 'Alumno', type: 'text', width: 30 },
  { header: 'DNI', type: 'text', width: 12 },
  { header: 'Nacimiento', type: 'date', width: 12 },
  { header: 'Grupo', type: 'text', width: 18 },
  { header: 'Estado', type: 'text', width: 11 },
  { header: 'Apoderado principal', type: 'text', width: 30 },
  { header: 'Celular', type: 'text', width: 13 },
  { header: 'Inicio de matrícula', type: 'date', width: 13 },
  { header: 'Estado de matrícula', type: 'text', width: 12 },
  { header: 'Plan', type: 'text', width: 18 },
  { header: 'Mensualidad', type: 'money', width: 12 },
  { header: 'Descuento', type: 'money', width: 11 },
  { header: 'Neto', type: 'money', width: 11 },
  { header: 'Próximo vencimiento', type: 'date', width: 13 },
  { header: 'Estado de pago', type: 'text', width: 12 },
  { header: 'Deuda vencida', type: 'money', width: 12 },
  // B13
  { header: 'Uniforme', type: 'text', width: 22 },
  { header: 'Descanso hasta', type: 'date', width: 13 },
] as const;

/**
 * Student roster (replaces the academy's Excel): one row per current enrollment (ACTIVE or
 * PAUSED; a student without one gets a single row). Payment columns per student: overdue debt
 * (grace of the charge's site), status like the student account and next due date (oldest
 * open charge not overdue, else the next period of an active enrollment).
 */
export async function studentsReport(rc: ReportContext, q: StudentsReportQuery): Promise<Workbook> {
  const status = q.status === 'active' ? Prisma.sql`s.status = 'ACTIVE'` : Prisma.sql`TRUE`;
  const inGroup = q.groupId ? Prisma.sql`AND e.group_id = ${q.groupId}::uuid` : Prisma.empty;
  const rows = await rc.db.$queryRaw<Row[]>`
    SELECT s.id AS "studentId", si.name AS site, s.last_name AS "lastName",
           s.first_name AS "firstName", s.document_number AS document,
           s.birth_date AS "birthDate", s.status::text AS status,
           pg.name AS guardian, pg.phone, gr.name AS "groupName", e.start_date AS "startDate",
           e.status::text AS "enrollmentStatus", fp.name AS plan, fp.amount::text AS "planAmount",
           fp.billing_mode::text AS "billingMode", fp.due_day AS "dueDay",
           e.discount_amount::text AS "discountAmount", e.discount_percent AS "discountPercent",
           e.billing_anchor_date AS anchor, e.billing_periods_issued AS "periodsIssued",
           EXISTS (
             SELECT 1 FROM charges uc
             WHERE uc.student_id = s.id AND uc.concept = 'UNIFORM'
               AND uc.status IN ('PENDING', 'PARTIALLY_PAID', 'PAID')
               AND NOT EXISTS (SELECT 1 FROM uniform_deliveries ud
                               WHERE ud.charge_id = uc.id AND ud.revoked_at IS NULL)
           ) AS "uniformPending",
           (SELECT max(ud.delivered_on) FROM uniform_deliveries ud
             WHERE ud.student_id = s.id AND ud.revoked_at IS NULL) AS "uniformOn",
           (SELECT max(el.end_date) FROM enrollment_leaves el
             WHERE el.enrollment_id = e.id AND el.cancelled_at IS NULL
               AND el.start_date <= ${rc.today}::date AND el.end_date >= ${rc.today}::date
           ) AS "leaveUntil"
    FROM students s JOIN sites si ON si.id = s.site_id
    ${PRIMARY_GUARDIAN}
    LEFT JOIN (enrollments e JOIN groups gr ON gr.id = e.group_id AND gr.deleted_at IS NULL)
      ON e.student_id = s.id AND e.status IN ('ACTIVE', 'PAUSED') ${inGroup}
    LEFT JOIN fee_plans fp ON fp.id = e.fee_plan_id
    WHERE s.deleted_at IS NULL AND ${scopeSql(rc.ctx, Prisma.raw('s.site_id'))} AND ${status}
      AND ${q.groupId ? Prisma.sql`e.id IS NOT NULL` : Prisma.sql`TRUE`}
    ORDER BY si.name, s.last_name, s.first_name, s.id, gr.name, e.start_date
    LIMIT ${FETCH_LIMIT}`;
  const ids = [...new Set(rows.map((r) => r.studentId))];
  const debts = ids.length
    ? await rc.db.$queryRaw<Debt[]>`
        SELECT c.student_id AS "studentId",
               (sum(${chargeOverdueAmountSql(rc.today)}) FILTER (WHERE ${chargeOverdueSql(rc.today)}))::numeric(12, 2)::text AS "overdueAmount",
               min(${chargeNextDueSql}) FILTER (WHERE NOT (${chargeOverdueSql(rc.today)})) AS "nextDue",
               coalesce(bool_or(NOT (${chargeOverdueSql(rc.today)})
                 AND ${chargeNextDueSql} <= ${rc.today}::date + si.due_soon_reminder_days), false) AS "dueSoon"
        FROM charges c JOIN sites cs ON cs.id = c.site_id
             JOIN students st ON st.id = c.student_id JOIN sites si ON si.id = st.site_id
        WHERE c.student_id = ANY(${ids}::uuid[]) AND c.status IN ('PENDING', 'PARTIALLY_PAID')
          AND ${scopeSql(rc.ctx, Prisma.raw('c.site_id'))}
        GROUP BY c.student_id`
    : [];
  const debtOf = new Map(debts.map((d) => [d.studentId, d]));
  const nextPeriod = new Map<string, string>();
  for (const r of rows) {
    const p = period(r);
    const prev = nextPeriod.get(r.studentId);
    if (p && (!prev || p < prev)) nextPeriod.set(r.studentId, p);
  }
  return {
    sheets: [
      {
        name: 'Alumnos',
        columns: [...COLUMNS],
        rows: rows.map((r): Cell[] => {
          const d = debtOf.get(r.studentId);
          const fee = fees(r);
          const account = d?.overdueAmount ? 'OVERDUE' : d?.dueSoon ? 'DUE_SOON' : 'UP_TO_DATE';
          return [
            r.site,
            personName(r.lastName, r.firstName),
            r.document,
            isoDay(r.birthDate),
            r.groupName,
            label(STUDENT_STATUS, r.status),
            r.guardian,
            r.phone,
            isoDay(r.startDate),
            label(ENROLLMENT_STATUS, r.enrollmentStatus),
            r.plan,
            fee?.base ?? null,
            fee?.discount ?? null,
            fee?.net ?? null,
            isoDay(d?.nextDue ?? null) ?? nextPeriod.get(r.studentId) ?? null,
            ACCOUNT_STATUS[account] ?? null,
            d?.overdueAmount ?? '0.00',
            uniformCell(r),
            isoDay(r.leaveUntil),
          ];
        }),
      },
    ],
  };
}

/** "Pendiente" while a charged uniform was not handed over, else the last delivery date. */
function uniformCell(r: Row): string | null {
  if (r.uniformPending) return 'Pendiente';
  const on = isoDay(r.uniformOn);
  return on ? `Entregado ${on.split('-').reverse().join('/')}` : null;
}

function fees(r: Row) {
  if (r.planAmount === null) return null;
  const base = moneyToCents(r.planAmount);
  const off = discountCents(base, {
    amountCents: moneyToCents(r.discountAmount ?? '0.00'),
    percent: r.discountPercent ?? 0,
  });
  return { base: centsToMoney(base), discount: centsToMoney(off), net: centsToMoney(base - off) };
}

/** Next period start of an ACTIVE enrollment that bills something (null otherwise). */
function period(r: Row): string | null {
  if (r.enrollmentStatus !== 'ACTIVE' || !r.billingMode || !r.anchor) return null;
  if (fees(r)?.net === '0.00') return null;
  const p = periodOf(
    { billingMode: r.billingMode, dueDay: r.dueDay },
    isoDay(r.anchor) ?? '',
    r.periodsIssued ?? 0,
  );
  return p?.start ?? null;
}
