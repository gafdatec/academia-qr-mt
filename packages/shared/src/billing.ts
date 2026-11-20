import { z } from 'zod';
import { PageQuerySchema } from './auth.js';
import { addDaysIso, IsoDateSchema } from './dates.js';
import { InstallmentPlanSchema } from './installments.js';
import { MAX_AMOUNT_CENTS, MoneySchema, moneyToCents } from './money.js';
import { cleanText } from './text.js';

/**
 * Billing (B10, ARQUITECTURA §7.3, rule confirmed by the client on 2026-11-09):
 * the monthly fee runs from the enrollment's anchor day to the same day of the next month
 * (15/11 → 15/12; 31/01 → 28/02 → 31/03, always computed from the anchor). Each period is one
 * charge due on its first day. Paying late never moves the cycle.
 */

/** Mirrors the Prisma `ChargeConcept` enum. */
export const CHARGE_CONCEPTS = [
  'MONTHLY_FEE',
  'ENROLLMENT_FEE',
  'UNIFORM',
  'TOURNAMENT',
  'OTHER',
] as const;
export type ChargeConceptName = (typeof CHARGE_CONCEPTS)[number];
/** Concepts staff may charge by hand (the monthly fee is always generated). */
export const MANUAL_CHARGE_CONCEPTS = ['ENROLLMENT_FEE', 'UNIFORM', 'TOURNAMENT', 'OTHER'] as const;

/** Mirrors the Prisma `ChargeStatus` enum. CANCELLED is legacy (B2) and never set by B10. */
export const CHARGE_STATUSES = [
  'PENDING',
  'PARTIALLY_PAID',
  'PAID',
  'WAIVED',
  'CANCELLED',
] as const;
export type ChargeStatusName = (typeof CHARGE_STATUSES)[number];
/** Charges that still count as debt. */
export const OPEN_CHARGE_STATUSES = ['PENDING', 'PARTIALLY_PAID'] as const;

/** Mirrors the Prisma `PaymentMethod` enum. */
export const PAYMENT_METHODS = ['CASH', 'YAPE', 'PLIN', 'BANK_TRANSFER', 'CARD', 'OTHER'] as const;
export type PaymentMethodName = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_STATUSES = ['VALID', 'VOIDED'] as const;
export type PaymentStatusName = (typeof PAYMENT_STATUSES)[number];

/** Periods are issued this many days before they start (at least; see site reminder days). */
export const BILLING_HORIZON_DAYS = 7;
/** Safety cap of periods issued for one enrollment in one run. */
export const MAX_PERIODS_PER_RUN = 24;
/** Upcoming periods a payment may issue in advance (`advancePeriods`). */
export const MAX_ADVANCE_PERIODS = 12;
/** A payment may be dated at most this many days back (paper receipts typed later). */
export const PAYMENT_MAX_DAYS_BACK = 60;
/** The billing anchor of an enrollment may be at most this far from today. */
export const MAX_ANCHOR_DAYS = 366;

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function parts(date: string): [number, number, number] {
  const m = ISO.exec(date);
  if (!m) throw new Error(`invalid ISO date: ${date}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

function iso(year: number, month1: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * `anchor` + `months`, keeping the anchor's day and clamping it to the month's length:
 * 2026-01-31 + 1 = 2026-02-28, + 2 = 2026-03-31 (never chained from a clamped date).
 */
export function addMonthsClamped(anchor: string, months: number): string {
  const [y, m, d] = parts(anchor);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month1 = (index % 12) + 1;
  return iso(year, month1, Math.min(d, daysInMonth(year, month1)));
}

export interface BillingPeriod {
  /** 0-based period number counted from the anchor. */
  index: number;
  start: string;
  /** Inclusive last day of the period. */
  end: string;
  dueDate: string;
}

/** ENROLLMENT_CYCLE period `k`: [anchor + k months, anchor + k+1 months), due on its start. */
export function monthlyPeriod(anchor: string, k: number): BillingPeriod {
  const start = addMonthsClamped(anchor, k);
  return { index: k, start, end: addDaysIso(addMonthsClamped(anchor, k + 1), -1), dueDate: start };
}

/**
 * CALENDAR_MONTH period `k`: the calendar month `k` months after the anchor's month. The first
 * one starts on the anchor; the due date is `dueDay` of the month (never before the start).
 */
export function calendarPeriod(anchor: string, k: number, dueDay: number): BillingPeriod {
  const [y, m] = parts(anchor);
  const first = addMonthsClamped(iso(y, m, 1), k);
  const [fy, fm] = parts(first);
  const start = k === 0 ? anchor : first;
  const end = iso(fy, fm, daysInMonth(fy, fm));
  const due = iso(fy, fm, Math.min(dueDay, daysInMonth(fy, fm)));
  // ISO dates compare as strings (Math.max would coerce them to NaN).
  return { index: k, start, end, dueDate: [due, start].sort()[1] ?? start };
}

/**
 * Period `k` of an enrollment under its plan's billing mode; null when the mode has no automatic
 * billing (SESSION_PACKAGE) or a CALENDAR_MONTH plan lacks its due day.
 */
export function periodOf(
  plan: { billingMode: string; dueDay: number | null },
  anchor: string,
  k: number,
): BillingPeriod | null {
  if (plan.billingMode === 'ENROLLMENT_CYCLE') return monthlyPeriod(anchor, k);
  if (plan.billingMode === 'CALENDAR_MONTH' && plan.dueDay != null) {
    return calendarPeriod(anchor, k, plan.dueDay);
  }
  return null;
}

/** Discount of an enrollment: a fixed amount (S/) or a percentage of the plan, never both. */
export interface DiscountRule {
  amountCents: number;
  percent: number;
}

/** Discount in cents for a base amount: percent rounds half up; amounts never exceed the base. */
export function discountCents(baseCents: number, rule: DiscountRule): number {
  if (rule.percent > 0)
    return Math.min(baseCents, Math.floor((baseCents * rule.percent + 50) / 100));
  return Math.min(baseCents, Math.max(0, rule.amountCents));
}

/** Status of a non-waived charge from its net amount and what was paid (all in cents). */
export function chargeStatusOf(netCents: number, paidCents: number): ChargeStatusName {
  if (paidCents >= netCents) return 'PAID';
  return paidCents > 0 ? 'PARTIALLY_PAID' : 'PENDING';
}

/** Overdue: still open and `dueDate + graceDays < today` (Lima). */
export function isOverdue(dueDate: string, today: string, graceDays: number): boolean {
  return dueDate < addDaysIso(today, -graceDays);
}

export const ACCOUNT_STATUSES = ['UP_TO_DATE', 'DUE_SOON', 'OVERDUE'] as const;
export type AccountStatusName = (typeof ACCOUNT_STATUSES)[number];

// ---------------------------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------------------------

const ReasonSchema = cleanText(3, 300);
const PositiveMoneySchema = MoneySchema.refine((v) => moneyToCents(v) > 0, {
  message: 'must be greater than 0',
});

export const ChargeListQuerySchema = PageQuerySchema.extend({
  studentId: z.uuid().optional(),
  enrollmentId: z.uuid().optional(),
  concept: z.enum(CHARGE_CONCEPTS).optional(),
  /** `OPEN` = PENDING + PARTIALLY_PAID; `OVERDUE` = open and past due + grace of its site. */
  status: z.enum([...CHARGE_STATUSES, 'OPEN', 'OVERDUE', 'ALL']).default('ALL'),
  dueFrom: IsoDateSchema.optional(),
  dueTo: IsoDateSchema.optional(),
}).refine((v) => !v.dueFrom || !v.dueTo || v.dueFrom <= v.dueTo, {
  message: 'must be on or after dueFrom',
  path: ['dueTo'],
});
export type ChargeListQuery = z.output<typeof ChargeListQuerySchema>;

/** Hand-made charge (matrícula, uniforme, torneo, otro). Due today when `dueDate` is omitted. */
export const ManualChargeCreateSchema = z
  .object({
    studentId: z.uuid(),
    concept: z.enum(MANUAL_CHARGE_CONCEPTS),
    description: cleanText(3, 200),
    amount: PositiveMoneySchema,
    dueDate: IsoDateSchema.optional(),
    /** B13: payment plan agreed when the charge is created (pago a cuenta). */
    installments: InstallmentPlanSchema.optional(),
  })
  .strict();
export type ManualChargeCreateData = z.output<typeof ManualChargeCreateSchema>;

/** Waive (exonerar) what is still owed on a charge. The reason is audited. */
export const ChargeWaiveSchema = z.object({ reason: ReasonSchema }).strict();
export type ChargeWaiveData = z.output<typeof ChargeWaiveSchema>;

/**
 * Registers a payment of a student. The money goes to the given `chargeIds` first (in order),
 * then to the oldest open charges; what is left stays as credit (saldo a favor) and is used by
 * the next charges issued. `advancePeriods` first issues that many upcoming monthly periods of
 * `enrollmentId` (pago adelantado). Idempotent on `clientRef`.
 */
export const PaymentCreateBaseSchema = z
  .object({
    studentId: z.uuid(),
    amount: PositiveMoneySchema,
    method: z.enum(PAYMENT_METHODS),
    operationNumber: cleanText(1, 60).nullable().optional(),
    /** Defaults to now; at most {@link PAYMENT_MAX_DAYS_BACK} days back, never in the future. */
    paidAt: z.iso.datetime({ offset: true }).optional(),
    notes: cleanText(1, 500).nullable().optional(),
    chargeIds: z.array(z.uuid()).max(50).optional(),
    enrollmentId: z.uuid().optional(),
    advancePeriods: z.int().min(1).max(MAX_ADVANCE_PERIODS).optional(),
    clientRef: z.uuid({ version: 'v7', message: 'must be a UUID v7' }),
  })
  .strict();

export const PaymentCreateSchema = PaymentCreateBaseSchema.refine(
  (v) => (v.advancePeriods === undefined) === (v.enrollmentId === undefined),
  {
    message: 'advancePeriods and enrollmentId go together',
    path: ['advancePeriods'],
  },
).refine((v) => !v.chargeIds || new Set(v.chargeIds).size === v.chargeIds.length, {
  message: 'must not repeat a charge',
  path: ['chargeIds'],
});
export type PaymentCreateInput = z.input<typeof PaymentCreateSchema>;
export type PaymentCreateData = z.output<typeof PaymentCreateSchema>;

export const PaymentVoidSchema = z.object({ reason: ReasonSchema }).strict();
export type PaymentVoidData = z.output<typeof PaymentVoidSchema>;

export const PaymentListQuerySchema = PageQuerySchema.extend({
  studentId: z.uuid().optional(),
  status: z.enum(PAYMENT_STATUSES).optional(),
  method: z.enum(PAYMENT_METHODS).optional(),
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
}).refine((v) => !v.from || !v.to || v.from <= v.to, {
  message: 'must be on or after from',
  path: ['to'],
});
export type PaymentListQuery = z.output<typeof PaymentListQuerySchema>;

/** Largest payment accepted (same cap as plan amounts). */
export const MAX_PAYMENT_CENTS = MAX_AMOUNT_CENTS;
