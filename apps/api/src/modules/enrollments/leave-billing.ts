import { addDaysIso, monthlyPeriod } from '@alq/shared';
import { feeDescription, issuePeriods, settle } from '../billing/billing.db.js';
import type { Tx } from '../people/people.db.js';
import { fromDbDate, toDbDate } from '../people/people.mapper.js';
import { nextPeriodStart } from './enrollments.mapper.js';

export interface ShiftResult {
  /** Days the cycle actually moved (0 = plan without automatic shift). */
  shiftDays: number;
  /** Charges whose period or dates changed. */
  charges: number;
  /** Charges issued early so the period of the leave exists. */
  issued: string[];
}

const NONE: ShiftResult = { shiftDays: 0, charges: 0, issued: [] };

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * B13 leave (descanso): moves the monthly cycle of an enrollment `delta` days (negative = give
 * days back) for everything after `from` (Lima date, first day of the leave). Only plans
 * anchored to the enrollment day (ENROLLMENT_CYCLE, the client's rule) have a cycle to move.
 *
 *  1. Periods starting on or before `from` are issued first (the period of the leave exists).
 *  2. `m` = periods starting on or before `from`; the cycle is re-anchored on
 *     `start(m) + delta` with `issued − m` periods already issued (same technique as resuming
 *     a pause, B10): later periods are computed from the new anchor, without gaps.
 *  3. Charges already issued for periods ≥ m take the dates of their new period (their payment
 *     plan parts move the same number of days); the charge right before them ends later.
 *
 * Caller holds `lockBilling` and the enrollment row (FOR UPDATE) and settles afterwards.
 */
export async function shiftBilling(
  tx: Tx,
  enrollmentId: string,
  from: string,
  delta: number,
): Promise<ShiftResult> {
  if (delta === 0) return NONE;
  const before = await tx.enrollment.findUniqueOrThrow({
    where: { id: enrollmentId },
    select: { status: true, feePlan: { select: { billingMode: true } } },
  });
  if (before.status !== 'ACTIVE' || before.feePlan?.billingMode !== 'ENROLLMENT_CYCLE') {
    return NONE;
  }
  const issued = await issuePeriods(tx, enrollmentId, { until: from });
  const e = await tx.enrollment.findUniqueOrThrow({
    where: { id: enrollmentId },
    select: {
      startDate: true,
      billingAnchorDate: true,
      billingPeriodsIssued: true,
      group: { select: { name: true } },
    },
  });
  const anchor = fromDbDate(e.billingAnchorDate);
  let m = 0;
  while (m < e.billingPeriodsIssued && monthlyPeriod(anchor, m).start <= from) m++;
  const oldStart = monthlyPeriod(anchor, m).start;
  const newAnchor = addDaysIso(oldStart, delta);
  // Giving days back never crosses the start of the leave or of the enrollment.
  if (newAnchor <= from || newAnchor < fromDbDate(e.startDate)) return NONE;

  const later = await tx.charge.findMany({
    where: {
      enrollmentId,
      concept: 'MONTHLY_FEE',
      periodStart: { gte: toDbDate(oldStart) },
    },
    orderBy: { periodStart: 'asc' },
    select: { id: true, periodStart: true },
  });
  // Move forward from the last charge (backward from the first): the unique
  // (enrollment, concept, period_start) never sees two charges on the same day.
  const ordered = delta > 0 ? [...later].reverse() : later;
  let touched = 0;
  for (const charge of ordered) {
    if (!charge.periodStart) continue;
    const was = fromDbDate(charge.periodStart);
    let j = m;
    while (j < m + 1200 && monthlyPeriod(anchor, j).start < was) j++;
    if (monthlyPeriod(anchor, j).start !== was) continue; // not a period of this cycle
    const p = monthlyPeriod(newAnchor, j - m);
    await tx.charge.update({
      where: { id: charge.id },
      data: {
        periodStart: toDbDate(p.start),
        periodEnd: toDbDate(p.end),
        dueDate: toDbDate(p.dueDate),
        description: feeDescription(p.start, p.end, e.group.name),
      },
    });
    const moved = daysBetween(was, p.start);
    // Parts of a payment plan keep their distance to the period (order: no date collision,
    // the deferred guard only checks ascending dates at commit).
    await tx.$executeRaw`
      UPDATE charge_installments SET due_date = due_date + ${moved}::int
      WHERE charge_id = ${charge.id}::uuid`;
    touched++;
  }
  // The period of the leave (the one right before the moved ones) ends later.
  const previous = await tx.charge.findFirst({
    where: {
      enrollmentId,
      concept: 'MONTHLY_FEE',
      periodEnd: toDbDate(addDaysIso(oldStart, -1)),
      periodStart: { lt: toDbDate(oldStart) },
    },
    select: { id: true, periodStart: true },
  });
  if (previous?.periodStart) {
    const end = addDaysIso(newAnchor, -1);
    await tx.charge.update({
      where: { id: previous.id },
      data: {
        periodEnd: toDbDate(end),
        description: feeDescription(fromDbDate(previous.periodStart), end, e.group.name),
      },
    });
    touched++;
  }
  await tx.enrollment.update({
    where: { id: enrollmentId },
    data: {
      billingAnchorDate: toDbDate(newAnchor),
      billingPeriodsIssued: e.billingPeriodsIssued - m,
    },
  });
  return { shiftDays: Math.abs(delta), charges: touched, issued };
}

/**
 * After a shift: credit pays charges issued early, the enrollment row is touched (the offline
 * roster re-sends students whose enrollment changed) and the next due date is returned.
 */
export async function afterShift(
  tx: Tx,
  enrollmentId: string,
  studentId: string,
  shift: ShiftResult,
  now: Date,
): Promise<string | null> {
  if (shift.issued.length > 0) await settle(tx, studentId);
  const e = await tx.enrollment.update({
    where: { id: enrollmentId },
    data: { updatedAt: now },
    select: {
      status: true,
      billingAnchorDate: true,
      billingPeriodsIssued: true,
      feePlan: { select: { billingMode: true, dueDay: true } },
    },
  });
  return nextPeriodStart(e);
}
