import {
  addDaysIso,
  type ChargeDto,
  centsToMoney,
  type EnrollmentBillingDto,
  limaInstant,
  MAX_ADVANCE_PERIODS,
  moneyToCents,
  PAYMENT_MAX_DAYS_BACK,
  PAYMENT_METHODS,
  type PaymentCreateInput,
  type StudentAccountDto,
} from '@alq/shared';
import { z } from 'zod';
import { moneyField } from '@/lib/catalog/fee-plan-form';
import { formatCalendarDate } from '@/lib/people/labels';
import { optionalTextField } from '@/lib/validation/fields';
import { isOpenCharge } from './labels';

/**
 * How the money is assigned (decision F8): AUTO = the API pays the oldest open charges and
 * keeps the rest as credit (B10 rule); CHARGES = the chosen charges first; ADVANCE = issue N
 * upcoming monthly fees of one enrollment and pay them (pago adelantado).
 */
export const ALLOCATION_MODES = ['AUTO', 'CHARGES', 'ADVANCE'] as const;
export type AllocationMode = (typeof ALLOCATION_MODES)[number];

/** Earliest payment date accepted: one day inside the API window (noon is sent). */
export function earliestPaidOn(today: string): string {
  return addDaysIso(today, -(PAYMENT_MAX_DAYS_BACK - 1));
}

export function paymentFormSchema(today: string) {
  const earliest = earliestPaidOn(today);
  return z
    .object({
      amount: moneyField('el monto'),
      method: z.enum(PAYMENT_METHODS),
      operationNumber: optionalTextField(1, 60),
      paidOn: z
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'Usa una fecha válida.' })
        .refine((d) => d <= today, { message: 'No puede ser una fecha futura.' })
        .refine((d) => d >= earliest, {
          message: `No puede ser anterior al ${formatCalendarDate(earliest)}.`,
        }),
      notes: optionalTextField(1, 500),
      allocation: z.enum(ALLOCATION_MODES),
      chargeIds: z.array(z.string()),
      enrollmentId: z.string(),
      advancePeriods: z.string().trim(),
    })
    .superRefine((v, ctx) => {
      if (v.allocation === 'CHARGES' && v.chargeIds.length === 0) {
        ctx.addIssue({ code: 'custom', path: ['chargeIds'], message: 'Marca al menos una cuota.' });
      }
      if (v.allocation === 'ADVANCE') {
        if (!v.enrollmentId) {
          ctx.addIssue({ code: 'custom', path: ['enrollmentId'], message: 'Elige la matrícula.' });
        }
        const n = /^\d+$/.test(v.advancePeriods) ? Number(v.advancePeriods) : Number.NaN;
        if (!(n >= 1 && n <= MAX_ADVANCE_PERIODS)) {
          ctx.addIssue({
            code: 'custom',
            path: ['advancePeriods'],
            message: `Usa de 1 a ${MAX_ADVANCE_PERIODS} meses.`,
          });
        }
      }
    });
}

export type PaymentFormInput = z.input<ReturnType<typeof paymentFormSchema>>;
export type PaymentFormData = z.output<ReturnType<typeof paymentFormSchema>>;

export function newPaymentFormValues(today: string, chargeId?: string): PaymentFormInput {
  return {
    amount: '',
    method: 'CASH',
    operationNumber: '',
    paidOn: today,
    notes: '',
    allocation: chargeId ? 'CHARGES' : 'AUTO',
    chargeIds: chargeId ? [chargeId] : [],
    enrollmentId: '',
    advancePeriods: '1',
  };
}

/** API body (`PaymentCreateSchema`). A past date is sent as noon in Lima; today = now. */
export function toPaymentPayload(
  studentId: string,
  data: PaymentFormData,
  clientRef: string,
  today: string,
): PaymentCreateInput {
  return {
    studentId,
    amount: data.amount,
    method: data.method,
    ...(data.operationNumber ? { operationNumber: data.operationNumber } : {}),
    ...(data.paidOn < today ? { paidAt: limaInstant(data.paidOn, '12:00').toISOString() } : {}),
    ...(data.notes ? { notes: data.notes } : {}),
    ...(data.allocation === 'CHARGES' ? { chargeIds: data.chargeIds } : {}),
    ...(data.allocation === 'ADVANCE'
      ? { enrollmentId: data.enrollmentId, advancePeriods: Number(data.advancePeriods) }
      : {}),
    clientRef,
  };
}

/** Enrollments that can be paid in advance: ACTIVE with an automatic monthly fee. */
export function advanceableEnrollments(
  account: Pick<StudentAccountDto, 'enrollments'>,
): EnrollmentBillingDto[] {
  return account.enrollments.filter(
    (e) => e.status === 'ACTIVE' && e.netMonthlyFee !== null && e.nextPeriodStart !== null,
  );
}

/** Open charges of the account, oldest due date first (the order the API pays them). */
export function openCharges(account: Pick<StudentAccountDto, 'charges'>): ChargeDto[] {
  return account.charges
    .filter(isOpenCharge)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
}

/**
 * Amount to suggest (string, PEN) for the chosen allocation, or null when nothing is owed.
 * ADVANCE suggests N months of the net fee (open charges are paid first by the API anyway).
 */
export function suggestedAmount(
  account: StudentAccountDto,
  allocation: AllocationMode,
  chargeIds: readonly string[],
  enrollmentId: string,
  periods: string,
): string | null {
  let cents = 0;
  if (allocation === 'AUTO') cents = moneyToCents(account.pendingAmount);
  if (allocation === 'CHARGES') {
    for (const c of openCharges(account)) {
      if (chargeIds.includes(c.id)) cents += moneyToCents(c.balance);
    }
  }
  if (allocation === 'ADVANCE') {
    const e = account.enrollments.find((x) => x.enrollmentId === enrollmentId);
    const n = /^\d+$/.test(periods) ? Number(periods) : 0;
    if (e?.netMonthlyFee && n >= 1 && n <= MAX_ADVANCE_PERIODS) {
      cents = moneyToCents(e.netMonthlyFee) * n;
    }
  }
  cents -= allocation === 'ADVANCE' ? 0 : moneyToCents(account.creditBalance);
  return cents > 0 ? centsToMoney(cents) : null;
}
