import {
  ATTENDANCE_STATUSES,
  type AttendanceCorrectionData,
  type AttendanceManualData,
  type AttendanceStatusName,
  addDaysIso,
  MANUAL_ATTENDANCE_MAX_DAYS_BACK,
} from '@alq/shared';
import { z } from 'zod';
import { formatCalendarDate } from '@/lib/people/labels';
import { textField } from '@/lib/validation/fields';

/** Reason of a manual record or a correction (API `cleanText(3, 500)`, audited). */
const reasonField = () => textField('el motivo', 3, 500);

/** Oldest day a manual record may use (API: today − 60, never ahead). */
export function oldestManualDate(today: string): string {
  return addDaysIso(today, -MANUAL_ATTENDANCE_MAX_DAYS_BACK);
}

/**
 * Manual record (B8 `AttendanceManualSchema`): group, day (today − 60 … today), status and a
 * mandatory reason. A makeup class (B10) consumes a credit and can only be PRESENT or LATE.
 */
export function manualFormSchema(today: string) {
  const oldest = oldestManualDate(today);
  return z
    .object({
      groupId: z.string().min(1, { message: 'Elige el grupo.' }),
      sessionDate: z
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'Usa una fecha válida.' })
        .refine((d) => d <= today, { message: 'No puede ser una fecha futura.' })
        .refine((d) => d >= oldest, {
          message: `Solo hasta ${MANUAL_ATTENDANCE_MAX_DAYS_BACK} días atrás (desde el ${formatCalendarDate(oldest)}).`,
        }),
      status: z.enum(ATTENDANCE_STATUSES),
      notes: reasonField(),
      /** The admin chose a makeup class (B10): a credit is then mandatory. */
      makeup: z.boolean(),
      makeupCreditId: z.string(),
    })
    .superRefine((v, ctx) => {
      if (v.makeup && !v.makeupCreditId) {
        ctx.addIssue({
          code: 'custom',
          path: ['makeupCreditId'],
          message: 'Elige el crédito de recuperación que se usará.',
        });
      }
      if (v.makeup && v.status !== 'PRESENT' && v.status !== 'LATE') {
        ctx.addIssue({
          code: 'custom',
          path: ['status'],
          message: 'Una clase de recuperación se registra como Presente o Tardanza.',
        });
      }
    });
}
export type ManualFormData = z.output<ReturnType<typeof manualFormSchema>>;

export function toManualPayload(
  studentId: string,
  data: ManualFormData,
  clientRef: string,
): AttendanceManualData {
  return {
    studentId,
    groupId: data.groupId,
    sessionDate: data.sessionDate,
    status: data.status,
    notes: data.notes,
    clientRef,
    ...(data.makeup && data.makeupCreditId ? { makeupCreditId: data.makeupCreditId } : {}),
  };
}

/** Correction (B8 `AttendanceCorrectionSchema`): the reason replaces the note and is audited. */
export const correctionFormSchema = z.object({
  status: z.enum(ATTENDANCE_STATUSES),
  notes: reasonField(),
});
export type CorrectionFormData = z.output<typeof correctionFormSchema>;

/** Sends the status only when it changed (a note-only correction keeps it). */
export function toCorrectionPayload(
  current: AttendanceStatusName,
  data: CorrectionFormData,
): AttendanceCorrectionData {
  return data.status === current
    ? { notes: data.notes }
    : { status: data.status, notes: data.notes };
}
