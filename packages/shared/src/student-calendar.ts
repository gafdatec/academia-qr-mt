import { z } from 'zod';

/** Calendar months a student calendar can look back / ahead from the current Lima month. */
export const STUDENT_CALENDAR_MONTHS_BACK = 36;
export const STUDENT_CALENDAR_MONTHS_AHEAD = 3;

export const StudentCalendarQuerySchema = z.object({
  /** `YYYY-MM`; default = the current Lima month. */
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'must be a month YYYY-MM' })
    .optional(),
});
export type StudentCalendarQuery = z.output<typeof StudentCalendarQuerySchema>;

export const CALENDAR_ENTRY_KINDS = [
  'PRESENT',
  'LATE',
  'EXCUSED',
  'ABSENT',
  'MAKEUP',
  'LEAVE',
  'CANCELLED',
  'SCHEDULED',
  'EXTRA',
] as const;
export type CalendarEntryKind = (typeof CALENDAR_ENTRY_KINDS)[number];

export interface CalendarEntryDto {
  groupId: string;
  groupName: string;
  /** 'HH:MM' of the earliest slot of that weekday (null for records without a slot). */
  startTime: string | null;
  kind: CalendarEntryKind;
  /** Cancellation reason, only for CANCELLED. */
  reason?: string;
}

export interface CalendarDayDto {
  date: string;
  entries: CalendarEntryDto[];
}

export interface StudentCalendarSummaryDto {
  expected: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  makeup: number;
  leave: number;
  cancelled: number;
  /** (present + late) * 100 / expected, one decimal; null when nothing was expected. */
  rate: number | null;
}

export type CalendarMakeupStatus = 'AVAILABLE' | 'USED' | 'EXPIRED';

export interface CalendarMakeupDto {
  id: string;
  cancelledOn: string;
  groupName: string;
  reason: string;
  expiresOn: string;
  status: CalendarMakeupStatus;
  usedOn: string | null;
}

export interface StudentCalendarDto {
  studentId: string;
  month: string;
  today: string;
  days: CalendarDayDto[];
  summary: StudentCalendarSummaryDto;
  makeups: CalendarMakeupDto[];
}
