// B34 · Showcase billing (pure): monthly cycles anchored to the start date (B10 rule, issued up to
// BILLING_HORIZON_DAYS ahead like the billing cron) and when each one was paid, by payer profile.
import { addDays, addMonthsClamped } from '../dates.js';
import { BILLING_HORIZON_DAYS } from '../demo-data.js';
import type { PlannedStudent } from './plan.js';
import type { Rng } from './random.js';

export interface PlannedCycle {
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  /** Business date of the payment; null = still owed (overdue, or not due yet). */
  paidOn: string | null;
}

export interface PlannedUniform {
  paidOn: string | null;
  deliveredOn: string | null;
}

export const UNIFORM_CENTS = 9_000;
export const UNIFORM_ITEMS = 'Camiseta, short y medias';

/** Payment date of one cycle for the payer profile (may land after today = not paid yet). */
function payDay(rng: Rng, student: PlannedStudent, dueDate: string): string {
  switch (student.payer) {
    case 'early':
      return addDays(dueDate, -rng.int(1, 5));
    case 'late':
    case 'debtor':
      return addDays(dueDate, rng.int(4, 15));
    default:
      return addDays(dueDate, rng.int(-1, 2));
  }
}

export function planCycles(rng: Rng, student: PlannedStudent, today: string): PlannedCycle[] {
  const horizon = addDays(today, BILLING_HORIZON_DAYS);
  const last = student.endDate && student.endDate < horizon ? student.endDate : horizon;
  const cycles: PlannedCycle[] = [];
  for (let k = 0; addMonthsClamped(student.startDate, k) <= last; k++) {
    const periodStart = addMonthsClamped(student.startDate, k);
    const periodEnd = addDays(addMonthsClamped(student.startDate, k + 1), -1);
    // The first month is paid on sign-up day together with the enrollment fee.
    let paidOn: string | null = k === 0 ? student.startDate : payDay(rng, student, periodStart);
    if (paidOn < student.startDate) paidOn = student.startDate;
    if (paidOn > today) paidOn = null;
    cycles.push({ periodStart, periodEnd, dueDate: periodStart, paidOn });
  }
  if (student.payer === 'debtor') {
    // Owes the last due month, and sometimes the one before (the "mayores deudas" list).
    const due = cycles.filter((c, k) => k > 0 && c.dueDate <= today);
    const owed = due.slice(rng.chance(0.4) ? -2 : -1);
    for (const c of owed) c.paidOn = null;
  }
  return cycles;
}

export function planUniform(
  rng: Rng,
  student: PlannedStudent,
  today: string,
): PlannedUniform | null {
  if (!student.uniform) return null;
  const paidOn = addDays(student.startDate, rng.int(0, 10));
  if (paidOn > today) return { paidOn: null, deliveredOn: null };
  const delivered = addDays(paidOn, rng.int(0, 3));
  return { paidOn, deliveredOn: delivered > today ? paidOn : delivered };
}

/** True when the student had an unpaid cycle past its due date on `date` (alert of B8). */
export function owedOn(cycles: PlannedCycle[], date: string): boolean {
  return cycles.some((c) => c.dueDate < date && (c.paidOn === null || c.paidOn >= date));
}
