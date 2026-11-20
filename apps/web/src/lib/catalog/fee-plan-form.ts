import {
  BILLING_MODES,
  type BillingModeName,
  type FeePlanCreateInput,
  type FeePlanDto,
  type FeePlanUpdateInput,
  MAX_SESSIONS_PER_CYCLE,
  moneyToCents,
} from '@alq/shared';
import { z } from 'zod';
import { optionalTextField, textField } from '@/lib/validation/fields';

const MONEY_PATTERN = /^(0|[1-9][0-9]{0,4})(\.[0-9]{1,2})?$/;

/**
 * Amount in soles typed as text ("120", "120.5", "120,50") → API money string. Never a JS
 * number: the API only accepts strings with up to 2 decimals (`MoneySchema`).
 */
export function moneyField(label: string, { positive = true } = {}) {
  return z
    .string()
    .trim()
    .transform((value) => value.replace(',', '.'))
    .pipe(
      z
        .string()
        .min(1, { message: `Ingresa ${label}.` })
        .regex(MONEY_PATTERN, {
          message: 'Escribe un monto como 120 o 120.50 (máx. S/ 99,999.99, 2 decimales).',
        })
        .refine((value) => !positive || moneyToCents(value) > 0, {
          message: 'El monto debe ser mayor que 0.',
        }),
    );
}

/** Whole number or empty (→ null); the range is checked only for the field the mode uses. */
const countField = z
  .string()
  .trim()
  .regex(/^\d*$/, { message: 'Usa un número entero.' })
  .transform((value) => (value === '' ? null : Number(value)));

function checkRange(
  value: number | null,
  path: string,
  missing: string,
  [min, max]: [number, number],
  ctx: z.RefinementCtx,
): void {
  if (value === null) ctx.addIssue({ code: 'custom', path: [path], message: missing });
  else if (value < min || value > max) {
    ctx.addIssue({ code: 'custom', path: [path], message: `Debe estar entre ${min} y ${max}.` });
  }
}

/**
 * Create and edit. Only the field of the chosen mode is used: CALENDAR_MONTH → due day
 * (1–28); SESSION_PACKAGE (existing plans only) → sessions. Same rule as `billingRuleErrors`.
 */
export const feePlanFormSchema = z
  .object({
    siteId: z.string(),
    name: textField('el nombre', 2, 80),
    amount: moneyField('el monto'),
    description: optionalTextField(1, 300),
    billingMode: z.enum(BILLING_MODES),
    dueDay: countField,
    sessionsPerCycle: countField,
  })
  .superRefine((v, ctx) => {
    if (v.billingMode === 'CALENDAR_MONTH') {
      checkRange(v.dueDay, 'dueDay', 'Ingresa el día de vencimiento.', [1, 28], ctx);
    }
    if (v.billingMode === 'SESSION_PACKAGE') {
      const limits: [number, number] = [1, MAX_SESSIONS_PER_CYCLE];
      checkRange(
        v.sessionsPerCycle,
        'sessionsPerCycle',
        'Ingresa el número de clases.',
        limits,
        ctx,
      );
    }
  });
export type FeePlanFormInput = z.input<typeof feePlanFormSchema>;
export type FeePlanFormData = z.output<typeof feePlanFormSchema>;

export function newFeePlanFormValues(siteId: string | null): FeePlanFormInput {
  return {
    siteId: siteId ?? '',
    name: '',
    amount: '',
    description: '',
    billingMode: 'ENROLLMENT_CYCLE',
    dueDay: '',
    sessionsPerCycle: '',
  };
}

export function feePlanFormValues(plan: FeePlanDto): FeePlanFormInput {
  return {
    siteId: plan.site.id,
    name: plan.name,
    amount: plan.amount,
    description: plan.description ?? '',
    billingMode: plan.billingMode,
    dueDay: plan.dueDay === null ? '' : String(plan.dueDay),
    sessionsPerCycle: plan.sessionsPerCycle === null ? '' : String(plan.sessionsPerCycle),
  };
}

/** Billing fields that go with a mode (the others are cleared). */
function billingFields(mode: BillingModeName, data: FeePlanFormData) {
  return {
    dueDay: mode === 'CALENDAR_MONTH' ? data.dueDay : null,
    sessionsPerCycle: mode === 'SESSION_PACKAGE' ? data.sessionsPerCycle : null,
  };
}

export function toFeePlanCreatePayload(data: FeePlanFormData): FeePlanCreateInput {
  return {
    siteId: data.siteId,
    name: data.name,
    amount: data.amount,
    ...(data.description === null ? {} : { description: data.description }),
    billingMode: data.billingMode,
    ...billingFields(data.billingMode, data),
  };
}

/**
 * PATCH body with the changed fields only (empty = no request). A mode change sends the whole
 * billing rule (the API merges and re-checks it); `cycleDays` only survives for packages.
 */
export function toFeePlanUpdatePayload(plan: FeePlanDto, data: FeePlanFormData) {
  const patch: FeePlanUpdateInput = {};
  if (data.name !== plan.name) patch.name = data.name;
  if (moneyToCents(data.amount) !== moneyToCents(plan.amount)) patch.amount = data.amount;
  if (data.description !== plan.description) patch.description = data.description;
  const fields = billingFields(data.billingMode, data);
  if (data.billingMode !== plan.billingMode) {
    patch.billingMode = data.billingMode;
    Object.assign(patch, fields);
    patch.cycleDays = data.billingMode === 'SESSION_PACKAGE' ? plan.cycleDays : null;
  } else {
    if (fields.dueDay !== plan.dueDay) patch.dueDay = fields.dueDay;
    if (fields.sessionsPerCycle !== plan.sessionsPerCycle) {
      patch.sessionsPerCycle = fields.sessionsPerCycle;
    }
  }
  return patch;
}
