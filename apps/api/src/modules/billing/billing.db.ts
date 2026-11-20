import {
  addDaysIso,
  BILLING_HORIZON_DAYS,
  centsToMoney,
  discountCents,
  MAX_PERIODS_PER_RUN,
  moneyToCents,
  periodOf,
} from '@alq/shared';
import type { Tx } from '../people/people.db.js';
import { fromDbDate, toDbDate } from '../people/people.mapper.js';

/** Exact cents of a Prisma Decimal / numeric string with 2 decimals. */
export const cents = (value: { toFixed(digits: number): string } | string): number =>
  moneyToCents(typeof value === 'string' ? value : value.toFixed(2));

/**
 * Serializes every money write of ONE student (payments, voids, waivers, charge issuing):
 * transaction-scoped advisory lock, released at commit/rollback. Lock order everywhere:
 * (student row →) billing lock → enrollment row → charges FOR UPDATE.
 */
export async function lockBilling(tx: Tx, studentId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('billing:' || ${studentId}::text, 0))`;
}

/** Periods are issued up to the later of 7 days ahead and the site's reminder days. */
export function billingHorizon(today: string, dueSoonReminderDays: number): string {
  return addDaysIso(today, Math.max(BILLING_HORIZON_DAYS, dueSoonReminderDays));
}

function ddmm(date: string): string {
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}

/** Text of a monthly fee charge (also rewritten when a leave moves its period, B13). */
export function feeDescription(start: string, end: string, groupName: string): string {
  return `Mensualidad ${ddmm(start)} – ${ddmm(end)} · ${groupName}`.slice(0, 200);
}

export interface IssueOptions {
  /** Issue every period that starts on or before this date. */
  until: string;
  /** Then issue this many more periods (pago adelantado). */
  extra?: number;
}

/**
 * Issues the monthly charges of an ACTIVE enrollment with a fee plan (ARQUITECTURA §7.3): period
 * k = [anchor + k months, anchor + k+1 months), due on its first day, amount = plan − discount
 * (percent or soles) at issue time. Idempotent: the enrollment row is locked and its counter
 * `billing_periods_issued` only moves forward; the unique (enrollment, concept, period_start)
 * backs it up. A period with a net amount of 0 (100 % scholarship) is skipped. Caller holds
 * {@link lockBilling}. Returns the ids of the charges created.
 */
export async function issuePeriods(
  tx: Tx,
  enrollmentId: string,
  opts: IssueOptions,
): Promise<string[]> {
  await tx.$queryRaw`SELECT id FROM enrollments WHERE id = ${enrollmentId}::uuid FOR UPDATE`;
  const e = await tx.enrollment.findUniqueOrThrow({
    where: { id: enrollmentId },
    select: {
      id: true,
      studentId: true,
      status: true,
      billingAnchorDate: true,
      billingPeriodsIssued: true,
      discountAmount: true,
      discountPercent: true,
      feePlan: { select: { amount: true, billingMode: true, dueDay: true } },
      group: { select: { name: true, siteId: true } },
    },
  });
  if (e.status !== 'ACTIVE' || !e.feePlan) return [];
  const plan = e.feePlan;
  const anchor = fromDbDate(e.billingAnchorDate);
  const base = cents(plan.amount);
  const discount = discountCents(base, {
    amountCents: cents(e.discountAmount),
    percent: e.discountPercent,
  });
  let extra = opts.extra ?? 0;
  let k = e.billingPeriodsIssued;
  const created: string[] = [];
  for (let n = 0; n < MAX_PERIODS_PER_RUN + (opts.extra ?? 0); n++) {
    const p = periodOf(plan, anchor, k);
    if (!p) break;
    if (p.start > opts.until) {
      if (extra <= 0) break;
      extra--;
    }
    k++;
    if (base - discount <= 0) continue;
    const exists = await tx.charge.findUnique({
      where: {
        enrollmentId_concept_periodStart: {
          enrollmentId: e.id,
          concept: 'MONTHLY_FEE',
          periodStart: toDbDate(p.start),
        },
      },
      select: { id: true },
    });
    if (exists) continue;
    const row = await tx.charge.create({
      data: {
        studentId: e.studentId,
        siteId: e.group.siteId,
        enrollmentId: e.id,
        concept: 'MONTHLY_FEE',
        periodStart: toDbDate(p.start),
        periodEnd: toDbDate(p.end),
        description: feeDescription(p.start, p.end, e.group.name),
        amount: centsToMoney(base),
        discount: centsToMoney(discount),
        dueDate: toDbDate(p.dueDate),
      },
      select: { id: true },
    });
    created.push(row.id);
  }
  if (k !== e.billingPeriodsIssued) {
    await tx.enrollment.update({ where: { id: e.id }, data: { billingPeriodsIssued: k } });
  }
  return created;
}

/**
 * Recomputes `amount_paid` and the status of charges from the allocations of VALID payments
 * (WAIVED stays WAIVED). Run after allocating, voiding or waiving.
 */
export async function refreshCharges(tx: Tx, chargeIds: readonly string[]): Promise<void> {
  if (chargeIds.length === 0) return;
  const ids = [...new Set(chargeIds)];
  await tx.$executeRaw`
    UPDATE charges c
    SET amount_paid = s.paid,
        status = (CASE
          WHEN c.status = 'WAIVED' THEN 'WAIVED'
          WHEN s.paid >= c.amount - c.discount THEN 'PAID'
          WHEN s.paid > 0 THEN 'PARTIALLY_PAID'
          ELSE 'PENDING' END)::"ChargeStatus",
        updated_at = now()
    FROM (
      SELECT c2.id, coalesce(sum(a.amount) FILTER (WHERE p.status = 'VALID'), 0) AS paid
      FROM charges c2
      LEFT JOIN payment_allocations a ON a.charge_id = c2.id
      LEFT JOIN payments p ON p.id = a.payment_id
      WHERE c2.id = ANY(${ids}::uuid[])
      GROUP BY c2.id
    ) s
    WHERE c.id = s.id`;
}

/**
 * Assigns every unallocated amount of the student's VALID payments (oldest payment first) to
 * the open charges (`preferred` first, in order, then oldest due date). What cannot be placed
 * stays as credit (saldo a favor). Caller holds {@link lockBilling}. Returns charges touched.
 */
export async function settle(
  tx: Tx,
  studentId: string,
  preferred: { paymentId?: string; chargeIds?: readonly string[] } = {},
): Promise<string[]> {
  const payments = await tx.$queryRaw<{ id: string; rem: string }[]>`
    SELECT p.id::text AS id, (p.amount - coalesce(sum(a.amount), 0))::numeric(12, 2)::text AS rem
    FROM payments p
    LEFT JOIN payment_allocations a ON a.payment_id = p.id
    WHERE p.student_id = ${studentId}::uuid AND p.status = 'VALID'
    GROUP BY p.id
    HAVING p.amount - coalesce(sum(a.amount), 0) > 0
    ORDER BY p.paid_at, p.id`;
  if (payments.length === 0) return [];
  const charges = await tx.$queryRaw<{ id: string; bal: string }[]>`
    SELECT id::text AS id, (amount - discount - amount_paid)::numeric(12, 2)::text AS bal
    FROM charges
    WHERE student_id = ${studentId}::uuid AND status IN ('PENDING', 'PARTIALLY_PAID')
    ORDER BY due_date, created_at, id
    FOR UPDATE`;
  if (charges.length === 0) return [];
  const order = preferred.chargeIds ?? [];
  const rank = (id: string) => {
    const i = order.indexOf(id);
    return i === -1 ? order.length : i;
  };
  const open = charges
    .map((c, i) => ({ id: c.id, bal: cents(c.bal), i }))
    .sort((a, b) => rank(a.id) - rank(b.id) || a.i - b.i);
  // The new payment of this request goes first, then older credit.
  const pays = payments
    .map((p, i) => ({ id: p.id, rem: cents(p.rem), i }))
    .sort(
      (a, b) =>
        Number(b.id === preferred.paymentId) - Number(a.id === preferred.paymentId) || a.i - b.i,
    );

  const touched: string[] = [];
  for (const pay of pays) {
    for (const charge of open) {
      if (pay.rem <= 0) break;
      if (charge.bal <= 0) continue;
      const amount = Math.min(pay.rem, charge.bal);
      await tx.$executeRaw`
        INSERT INTO payment_allocations (id, payment_id, charge_id, amount)
        VALUES (gen_random_uuid(), ${pay.id}::uuid, ${charge.id}::uuid, ${centsToMoney(amount)}::numeric)
        ON CONFLICT (payment_id, charge_id)
        DO UPDATE SET amount = payment_allocations.amount + EXCLUDED.amount`;
      pay.rem -= amount;
      charge.bal -= amount;
      touched.push(charge.id);
    }
  }
  await refreshCharges(tx, touched);
  return [...new Set(touched)];
}

/** Credit (saldo a favor) of a student: VALID payment money not assigned to any charge. */
export async function creditCents(db: Pick<Tx, '$queryRaw'>, studentId: string): Promise<number> {
  const rows = await db.$queryRaw<{ credit: string }[]>`
    SELECT coalesce(sum(p.amount - coalesce(a.total, 0)), 0)::numeric(12, 2)::text AS credit
    FROM payments p
    LEFT JOIN (
      SELECT payment_id, sum(amount) AS total FROM payment_allocations GROUP BY payment_id
    ) a ON a.payment_id = p.id
    WHERE p.student_id = ${studentId}::uuid AND p.status = 'VALID'`;
  return cents(rows[0]?.credit ?? '0.00');
}
