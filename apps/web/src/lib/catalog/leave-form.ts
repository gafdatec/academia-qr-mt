import {
  addDaysIso,
  type EnrollmentDto,
  LEAVE_MAX_DAYS,
  LEAVE_MAX_DAYS_AHEAD,
  LEAVE_MAX_DAYS_BACK,
  type LeaveCreateInput,
  type LeaveDto,
  type LeaveStateName,
  leaveDays,
} from '@alq/shared';
import { z } from 'zod';
import { formatCalendarDate } from '@/lib/people/labels';
import { textField } from '@/lib/validation/fields';
import { laterDate } from './enrollment-form';

/**
 * F15 leaves (descanso, B13). The API checks everything again; here the same limits become
 * Spanish messages, and the preview tells the admin how the due dates move BEFORE confirming
 * (decision of 17-nov-2026: computed in the web, the API answers the real next date).
 */
const dateText = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'Usa una fecha válida.' });

/** Earliest first day: today − 30 and never before the enrollment started. */
export function leaveStartBounds(
  enrollment: Pick<EnrollmentDto, 'startDate'>,
  today: string,
): { min: string; max: string } {
  const back = addDaysIso(today, -LEAVE_MAX_DAYS_BACK);
  return {
    min: laterDate(back, enrollment.startDate),
    max: addDaysIso(today, LEAVE_MAX_DAYS_AHEAD),
  };
}

export function leaveFormSchema(enrollment: Pick<EnrollmentDto, 'startDate'>, today: string) {
  const { min, max } = leaveStartBounds(enrollment, today);
  return z
    .object({
      startDate: dateText
        .refine((d) => d >= min, {
          message: `No puede empezar antes del ${formatCalendarDate(min)}.`,
        })
        .refine((d) => d <= max, {
          message: `No puede empezar después del ${formatCalendarDate(max)}.`,
        }),
      endDate: dateText,
      reason: textField('el motivo', 3, 300),
    })
    .superRefine((v, ctx) => {
      if (v.endDate < v.startDate) {
        ctx.addIssue({
          code: 'custom',
          path: ['endDate'],
          message: 'Debe ser igual o posterior al inicio.',
        });
      } else if (leaveDays(v.startDate, v.endDate) > LEAVE_MAX_DAYS) {
        ctx.addIssue({
          code: 'custom',
          path: ['endDate'],
          message: `Un descanso dura como máximo ${LEAVE_MAX_DAYS} días.`,
        });
      }
    });
}
export type LeaveFormInput = z.input<ReturnType<typeof leaveFormSchema>>;
export type LeaveFormData = z.output<ReturnType<typeof leaveFormSchema>>;

export function newLeaveFormValues(today: string): LeaveFormInput {
  return { startDate: today, endDate: addDaysIso(today, 13), reason: '' };
}

export function toLeavePayload(data: LeaveFormData): LeaveCreateInput {
  return { startDate: data.startDate, endDate: data.endDate, reason: data.reason };
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** What the preview says about the money (null = dates not valid yet). */
export type LeavePreview =
  | { kind: 'shift'; days: number; nextFrom: string | null; nextTo: string | null }
  | { kind: 'no-shift'; days: number }
  | null;

/**
 * Only monthly plans anchored to the enrollment move (B13 leave-billing): the next due date and
 * the payment day move the same days as the rest. Other plans (or none) keep their dates: the
 * leave only blocks the QR.
 */
export function leavePreview(
  enrollment: Pick<EnrollmentDto, 'status' | 'feePlan' | 'nextPeriodStart'>,
  startDate: string,
  endDate: string,
): LeavePreview {
  if (!ISO.test(startDate) || !ISO.test(endDate) || endDate < startDate) return null;
  const days = leaveDays(startDate, endDate);
  if (enrollment.status !== 'ACTIVE' || enrollment.feePlan?.billingMode !== 'ENROLLMENT_CYCLE') {
    return { kind: 'no-shift', days };
  }
  // A period that begins on or before the first day of rest only gets longer; the later ones
  // start `days` later. So the preview names the next date only when it really moves.
  const next =
    enrollment.nextPeriodStart && enrollment.nextPeriodStart > startDate
      ? enrollment.nextPeriodStart
      : null;
  return {
    kind: 'shift',
    days,
    nextFrom: next,
    nextTo: next ? addDaysIso(next, days) : null,
  };
}

/** "1 día" / "14 días". */
export function daysLabel(n: number): string {
  return n === 1 ? '1 día' : `${n} días`;
}

/** Badge of the leave in force or ahead (`EnrollmentDto.leave`, `StudentScheduleItem.leave`). */
export function leaveBadge(
  leave: { startDate: string; endDate: string } | null,
  today: string,
): string | null {
  if (!leave || leave.endDate < today) return null;
  return leave.startDate <= today
    ? `En descanso hasta el ${formatCalendarDate(leave.endDate)}`
    : `Descanso del ${formatCalendarDate(leave.startDate)} al ${formatCalendarDate(leave.endDate)}`;
}

export const LEAVE_STATE_LABELS: Record<LeaveStateName, string> = {
  SCHEDULED: 'Programado',
  ACTIVE: 'En curso',
  FINISHED: 'Terminado',
  CANCELLED: 'Anulado',
};

export const LEAVE_STATE_TONES = {
  SCHEDULED: 'neutral',
  ACTIVE: 'warning',
  FINISHED: 'muted',
  CANCELLED: 'muted',
} as const satisfies Record<LeaveStateName, 'neutral' | 'warning' | 'muted'>;

/** Leaves that can still change: scheduled or in course (API `LEAVE_NOT_OPEN` otherwise). */
export function isOpenLeave(leave: Pick<LeaveDto, 'state'>): boolean {
  return leave.state === 'SCHEDULED' || leave.state === 'ACTIVE';
}

/** "Terminar antes": last day of rest between the start and the day before the current end. */
export function endEarlySchema(leave: Pick<LeaveDto, 'startDate' | 'endDate'>) {
  const max = addDaysIso(leave.endDate, -1);
  return z.object({
    lastDay: dateText
      .refine((d) => d >= leave.startDate, {
        message: `No puede ser antes del ${formatCalendarDate(leave.startDate)}.`,
      })
      .refine((d) => d <= max, {
        message: `Debe ser antes del ${formatCalendarDate(leave.endDate)}.`,
      }),
  });
}
