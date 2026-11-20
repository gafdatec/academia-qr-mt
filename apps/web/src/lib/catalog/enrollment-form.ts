import {
  addDaysIso,
  type EnrollmentCreateInput,
  type EnrollmentDto,
  type EnrollmentEndInput,
  type EnrollmentUpdateInput,
  MAX_ANCHOR_DAYS,
  MAX_START_DAYS_AHEAD,
  moneyToCents,
} from '@alq/shared';
import { z } from 'zod';
import { formatCalendarDate } from '@/lib/people/labels';
import { moneyField } from './fee-plan-form';

/** The later of two ISO dates (they compare as strings; Math.max would give NaN). */
export function laterDate(a: string, b: string): string {
  return [a, b].sort()[1] ?? a;
}

export const DISCOUNT_KINDS = ['NONE', 'PERCENT', 'AMOUNT'] as const;
export type DiscountKind = (typeof DISCOUNT_KINDS)[number];

const dateField = (label: string) =>
  z
    .string()
    .trim()
    .min(1, { message: `Ingresa ${label}.` })
    .regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'Usa una fecha válida.' });

const discountFields = {
  feePlanId: z.string(),
  discountKind: z.enum(DISCOUNT_KINDS),
  discountPercent: z.string().trim(),
  discountAmount: z.string(),
  discountReason: z.string().transform((v) => v.trim().replace(/\s+/g, ' ')),
};

type DiscountForm = { [K in keyof typeof discountFields]: z.output<(typeof discountFields)[K]> };

/** Price of the chosen plan ("120.00"), or null when unknown. */
export type PlanAmountOf = (feePlanId: string) => string | null;

/**
 * One kind of discount (B10: % or S/, never both), always with a plan and a reason. The
 * amount cannot exceed the plan price (the API checks it too).
 */
function checkDiscount(v: DiscountForm, planAmountOf: PlanAmountOf, ctx: z.RefinementCtx) {
  if (v.discountKind === 'NONE') return;
  const issue = (path: string, message: string) =>
    ctx.addIssue({ code: 'custom', path: [path], message });
  if (!v.feePlanId) issue('discountKind', 'Un descuento necesita un plan de cuota.');
  if (v.discountKind === 'PERCENT') {
    const n = /^\d+$/.test(v.discountPercent) ? Number(v.discountPercent) : Number.NaN;
    if (!(n >= 1 && n <= 100)) issue('discountPercent', 'Usa un porcentaje entero de 1 a 100.');
  } else {
    const parsed = moneyField('el descuento').safeParse(v.discountAmount);
    if (!parsed.success)
      issue('discountAmount', parsed.error.issues[0]?.message ?? 'Monto inválido.');
    else {
      const price = v.feePlanId ? planAmountOf(v.feePlanId) : null;
      if (price !== null && moneyToCents(parsed.data) > moneyToCents(price)) {
        issue('discountAmount', 'El descuento no puede ser mayor que la cuota del plan.');
      }
    }
  }
  if (v.discountReason.length < 3 || v.discountReason.length > 200) {
    issue('discountReason', 'Indica el motivo del descuento (3 a 200 caracteres).');
  }
}

/** API discount fields from the form (the kind not chosen goes as zero). */
function discountPayload(v: DiscountForm) {
  const amount =
    v.discountKind === 'AMOUNT' ? (moneyField('').parse(v.discountAmount) as string) : '0.00';
  return {
    discountAmount: moneyToCents(amount) === 0 ? '0.00' : amount,
    discountPercent: v.discountKind === 'PERCENT' ? Number(v.discountPercent) : 0,
    discountReason: v.discountKind === 'NONE' ? null : v.discountReason,
  };
}

export interface EnrollmentLimits {
  /** Student's enrollment date (B7: an enrollment never starts before it). */
  minStart: string;
  today: string;
  planAmountOf: PlanAmountOf;
}

export function enrollmentCreateFormSchema({ minStart, today, planAmountOf }: EnrollmentLimits) {
  const maxStart = addDaysIso(today, MAX_START_DAYS_AHEAD);
  const maxAnchor = addDaysIso(today, MAX_ANCHOR_DAYS);
  return z
    .object({
      groupId: z.string().min(1, { message: 'Elige el grupo.' }),
      ...discountFields,
      startDate: dateField('la fecha de inicio'),
      useAnchor: z.boolean(),
      billingAnchorDate: z.string().trim(),
      allowOutOfCategory: z.boolean(),
    })
    .superRefine((v, ctx) => {
      const issue = (path: string, message: string) =>
        ctx.addIssue({ code: 'custom', path: [path], message });
      if (v.startDate < minStart) {
        issue(
          'startDate',
          `No puede ser antes de su inscripción (${formatCalendarDate(minStart)}).`,
        );
      } else if (v.startDate > maxStart) {
        issue('startDate', `Como máximo ${MAX_START_DAYS_AHEAD} días desde hoy.`);
      }
      if (v.useAnchor) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v.billingAnchorDate)) {
          issue('billingAnchorDate', 'Ingresa la fecha de su próximo pago.');
        } else if (v.billingAnchorDate < v.startDate) {
          issue('billingAnchorDate', 'No puede ser antes de la fecha de inicio.');
        } else if (v.billingAnchorDate > maxAnchor) {
          issue('billingAnchorDate', 'Como máximo un año desde hoy.');
        }
      }
      checkDiscount(v, planAmountOf, ctx);
    });
}
export type EnrollmentCreateFormInput = z.input<ReturnType<typeof enrollmentCreateFormSchema>>;
export type EnrollmentCreateFormData = z.output<ReturnType<typeof enrollmentCreateFormSchema>>;

export function newEnrollmentValues(today: string, minStart: string): EnrollmentCreateFormInput {
  return {
    groupId: '',
    feePlanId: '',
    discountKind: 'NONE',
    discountPercent: '',
    discountAmount: '',
    discountReason: '',
    startDate: laterDate(today, minStart),
    useAnchor: false,
    billingAnchorDate: '',
    allowOutOfCategory: false,
  };
}

export function toEnrollmentCreatePayload(
  studentId: string,
  data: EnrollmentCreateFormData,
): EnrollmentCreateInput {
  const discount = discountPayload(data);
  return {
    studentId,
    groupId: data.groupId,
    feePlanId: data.feePlanId || null,
    discountAmount: discount.discountAmount,
    discountPercent: discount.discountPercent,
    ...(discount.discountReason === null ? {} : { discountReason: discount.discountReason }),
    startDate: data.startDate,
    ...(data.useAnchor ? { billingAnchorDate: data.billingAnchorDate } : {}),
    allowOutOfCategory: data.allowOutOfCategory,
  };
}

/** Change of plan and/or discount of an open enrollment. */
export function enrollmentPlanFormSchema(planAmountOf: PlanAmountOf) {
  return z.object(discountFields).superRefine((v, ctx) => checkDiscount(v, planAmountOf, ctx));
}
export type EnrollmentPlanFormInput = z.input<ReturnType<typeof enrollmentPlanFormSchema>>;
export type EnrollmentPlanFormData = z.output<ReturnType<typeof enrollmentPlanFormSchema>>;

export function enrollmentPlanValues(e: EnrollmentDto): EnrollmentPlanFormInput {
  const percent = e.discountPercent > 0;
  const amount = moneyToCents(e.discountAmount) > 0;
  return {
    feePlanId: e.feePlan?.id ?? '',
    discountKind: percent ? 'PERCENT' : amount ? 'AMOUNT' : 'NONE',
    discountPercent: percent ? String(e.discountPercent) : '',
    discountAmount: amount ? e.discountAmount : '',
    discountReason: e.discountReason ?? '',
  };
}

/**
 * PATCH body with the changed fields only (empty = no request). A discount change sends both
 * kinds (one is zero) and the reason, so the API never mixes the old and the new one.
 */
export function toEnrollmentPlanPayload(
  e: EnrollmentDto,
  data: EnrollmentPlanFormData,
): EnrollmentUpdateInput {
  const patch: EnrollmentUpdateInput = {};
  const feePlanId = data.feePlanId || null;
  if (feePlanId !== (e.feePlan?.id ?? null)) patch.feePlanId = feePlanId;
  const next = discountPayload(data);
  const changed =
    moneyToCents(next.discountAmount) !== moneyToCents(e.discountAmount) ||
    next.discountPercent !== e.discountPercent ||
    (next.discountReason ?? null) !== (e.discountReason ?? null);
  if (changed) Object.assign(patch, next);
  return patch;
}

/** End date: between the start and today (or the start when it is still ahead). */
export function enrollmentEndFormSchema(startDate: string, today: string) {
  const latest = laterDate(startDate, today);
  return z
    .object({
      endDate: dateField('la fecha de fin'),
      reason: z.string().transform((v) => v.trim().replace(/\s+/g, ' ')),
    })
    .superRefine((v, ctx) => {
      if (v.endDate < startDate) {
        ctx.addIssue({
          code: 'custom',
          path: ['endDate'],
          message: 'No puede ser antes del inicio.',
        });
      } else if (v.endDate > latest) {
        ctx.addIssue({
          code: 'custom',
          path: ['endDate'],
          message: 'No puede ser una fecha futura.',
        });
      }
      if (v.reason !== '' && (v.reason.length < 3 || v.reason.length > 200)) {
        ctx.addIssue({ code: 'custom', path: ['reason'], message: 'Usa de 3 a 200 caracteres.' });
      }
    });
}
export type EnrollmentEndFormData = z.output<ReturnType<typeof enrollmentEndFormSchema>>;

export function toEnrollmentEndPayload(data: EnrollmentEndFormData): EnrollmentEndInput {
  return { endDate: data.endDate, ...(data.reason ? { reason: data.reason } : {}) };
}
