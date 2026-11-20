import { z } from 'zod';
import { IsoDateSchema } from './dates.js';
import { cleanText } from './text.js';

/**
 * B13 leaves (descanso, client feedback of 16-nov-2026): an injured student rests from
 * `startDate` to `endDate` (both inclusive, Lima). On those days there is no class for the
 * student (the QR answers STUDENT_ON_LEAVE) and the monthly cycle of enrollment-anchored plans
 * moves forward the same number of days: the paid period ends later and so do the next due
 * dates. Ending early or cancelling gives back the days not used.
 */
export const LEAVE_MAX_DAYS = 90;
export const LEAVE_MAX_DAYS_BACK = 30;
export const LEAVE_MAX_DAYS_AHEAD = 60;

export const LeaveCreateSchema = z
  .object({
    startDate: IsoDateSchema,
    endDate: IsoDateSchema,
    reason: cleanText(3, 300),
  })
  .strict()
  .refine((v) => v.endDate >= v.startDate, {
    message: 'must be on or after startDate',
    path: ['endDate'],
  });
export type LeaveCreateInput = z.input<typeof LeaveCreateSchema>;
export type LeaveCreateData = z.output<typeof LeaveCreateSchema>;

/** The student came back sooner: `lastDay` = last day of rest (≥ start, < current end). */
export const LeaveEndEarlySchema = z.object({ lastDay: IsoDateSchema }).strict();
export type LeaveEndEarlyData = z.output<typeof LeaveEndEarlySchema>;

export const LeaveCancelSchema = z.object({ reason: cleanText(3, 300) }).strict();
export type LeaveCancelData = z.output<typeof LeaveCancelSchema>;

export const LEAVE_STATES = ['SCHEDULED', 'ACTIVE', 'FINISHED', 'CANCELLED'] as const;
export type LeaveStateName = (typeof LEAVE_STATES)[number];

export interface LeaveDto {
  id: string;
  enrollmentId: string;
  studentId: string;
  startDate: string;
  endDate: string;
  /** Days of rest (inclusive). */
  days: number;
  /** Staff only (null for families). */
  reason: string | null;
  /** Days the monthly cycle moved (0 = plan without automatic shift). */
  shiftDays: number;
  state: LeaveStateName;
  cancelledAt: string | null;
  createdAt: string;
}

/** Result of creating, shortening or cancelling a leave. */
export interface LeaveResultDto {
  leave: LeaveDto;
  /** Charges whose dates moved. */
  shiftedCharges: number;
  /** Start (= due date) of the next monthly period after the change; null without billing. */
  nextPeriodStart: string | null;
}

/** Inclusive number of days between two ISO dates. */
export function leaveDays(startDate: string, endDate: string): number {
  return (
    Math.round(
      (Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000,
    ) + 1
  );
}

export function leaveState(
  leave: { startDate: string; endDate: string; cancelled: boolean },
  today: string,
): LeaveStateName {
  if (leave.cancelled) return 'CANCELLED';
  if (today < leave.startDate) return 'SCHEDULED';
  return today > leave.endDate ? 'FINISHED' : 'ACTIVE';
}
