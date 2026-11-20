import {
  addDaysIso,
  CANCELLATION_MAX_DAYS_AHEAD,
  CANCELLATION_MAX_DAYS_BACK,
  type ClassCancellationCreateData,
  type GroupScheduleDto,
  MANUAL_CHARGE_CONCEPTS,
  type ManualChargeCreateData,
  weekdayOf,
} from '@alq/shared';
import { z } from 'zod';
import { moneyField } from '@/lib/catalog/fee-plan-form';
import { formatCalendarDate } from '@/lib/people/labels';
import { textField } from '@/lib/validation/fields';

const dateText = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'Usa una fecha válida.' });

/** Reason of a waiver, a void or a revoke (API `cleanText(3, 300)`, audited). */
export const reasonFormSchema = z.object({ reason: textField('el motivo', 3, 300) });
export type ReasonFormInput = z.input<typeof reasonFormSchema>;

/** The API refuses manual charges due more than this far ahead (B10 charges.service). */
export const MANUAL_DUE_MAX_DAYS_AHEAD = 366;

/** Manual charge (B10 `ManualChargeCreateSchema`). */
export function chargeFormSchema(today: string) {
  const last = addDaysIso(today, MANUAL_DUE_MAX_DAYS_AHEAD);
  return z.object({
    concept: z.enum(MANUAL_CHARGE_CONCEPTS),
    description: textField('el detalle', 3, 200),
    amount: moneyField('el monto'),
    dueDate: dateText.refine((d) => d <= last, {
      message: `No puede vencer después del ${formatCalendarDate(last)}.`,
    }),
  });
}
export type ChargeFormInput = z.input<ReturnType<typeof chargeFormSchema>>;
export type ChargeFormData = z.output<ReturnType<typeof chargeFormSchema>>;

/** Default description per concept (the admin can change it). */
export const CONCEPT_DESCRIPTIONS: Record<(typeof MANUAL_CHARGE_CONCEPTS)[number], string> = {
  ENROLLMENT_FEE: 'Matrícula',
  UNIFORM: 'Uniforme',
  TOURNAMENT: 'Inscripción a torneo',
  OTHER: '',
};

export function newChargeFormValues(today: string): ChargeFormInput {
  return { concept: 'ENROLLMENT_FEE', description: 'Matrícula', amount: '', dueDate: today };
}

export function toChargePayload(studentId: string, data: ChargeFormData): ManualChargeCreateData {
  return {
    studentId,
    concept: data.concept,
    description: data.description,
    amount: data.amount,
    dueDate: data.dueDate,
  };
}

/** Slots of a group on the weekday of `date` (Lima calendar). */
export function slotsOn(
  schedules: readonly GroupScheduleDto[],
  date: string,
): readonly GroupScheduleDto[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const weekday = weekdayOf(date);
  return schedules
    .filter((s) => s.weekday === weekday)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}

/** Cancellation of a class (B10): −30…+60 days, whole day ('') or one slot of that weekday. */
export function cancellationFormSchema(today: string) {
  const from = addDaysIso(today, -CANCELLATION_MAX_DAYS_BACK);
  const to = addDaysIso(today, CANCELLATION_MAX_DAYS_AHEAD);
  return z.object({
    groupId: z.string().min(1, { message: 'Elige el grupo.' }),
    sessionDate: dateText.refine((d) => d >= from && d <= to, {
      message: `Elige una fecha entre el ${formatCalendarDate(from)} y el ${formatCalendarDate(to)}.`,
    }),
    groupScheduleId: z.string(),
    reason: textField('el motivo', 3, 300),
  });
}
export type CancellationFormInput = z.input<ReturnType<typeof cancellationFormSchema>>;
export type CancellationFormData = z.output<ReturnType<typeof cancellationFormSchema>>;

export function toCancellationPayload(data: CancellationFormData): ClassCancellationCreateData {
  return {
    groupId: data.groupId,
    sessionDate: data.sessionDate,
    groupScheduleId: data.groupScheduleId || null,
    reason: data.reason,
  };
}
