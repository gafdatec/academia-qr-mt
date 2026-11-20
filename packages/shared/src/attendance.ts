import { z } from 'zod';
import { PageQuerySchema } from './auth.js';
import { IsoDateSchema } from './dates.js';
import type { GroupScheduleDto, WeekdayName } from './groups.js';
import { minutesOfDay } from './groups.js';
import { QR_MAX_LENGTH } from './qr.js';
import type { StudentSiteRef } from './students.js';
import { cleanText } from './text.js';

/** Mirrors the Prisma `AttendanceStatus` enum. */
export const ATTENDANCE_STATUSES = ['PRESENT', 'LATE', 'EXCUSED', 'ABSENT'] as const;
export type AttendanceStatusName = (typeof ATTENDANCE_STATUSES)[number];
/** Mirrors the Prisma `AttendanceMethod` enum. */
export const ATTENDANCE_METHODS = ['QR', 'MANUAL'] as const;
export type AttendanceMethodName = (typeof ATTENDANCE_METHODS)[number];

/** Statuses that mean "the student came": they notify the guardians. */
export const ATTENDED_STATUSES: readonly AttendanceStatusName[] = ['PRESENT', 'LATE'];
/** Manual records may be added up to this many days back (corrections have no limit). */
export const MANUAL_ATTENDANCE_MAX_DAYS_BACK = 60;
/** Longest date range of an attendance listing. */
export const ATTENDANCE_MAX_RANGE_DAYS = 93;

/** Client-generated UUID v7: idempotency key of every attendance write (offline queue, B9). */
export const ClientRefSchema = z.uuid({ version: 'v7', message: 'must be a UUID v7' });
const ReasonSchema = cleanText(3, 500);

/** QR scan at the active site (x-site-id). The server decides group, status and debt. */
export const AttendanceScanSchema = z
  .object({
    qr: z.string().trim().min(1).max(QR_MAX_LENGTH),
    clientRef: ClientRefSchema,
    /** Registered device of the caller (scanner PWA); revoked devices are refused. */
    deviceId: z.uuid().optional(),
  })
  .strict();
export type AttendanceScanData = z.output<typeof AttendanceScanSchema>;

/**
 * Manual record (no QR, makeup class, excused absence…). `sessionDate` defaults to today
 * (Lima), may go back {@link MANUAL_ATTENDANCE_MAX_DAYS_BACK} days, never ahead. The reason
 * (`notes`) is mandatory and audited.
 */
export const AttendanceManualBaseSchema = z
  .object({
    studentId: z.uuid(),
    groupId: z.uuid(),
    sessionDate: IsoDateSchema.optional(),
    status: z.enum(ATTENDANCE_STATUSES),
    notes: ReasonSchema,
    clientRef: ClientRefSchema,
    /**
     * B10: makeup class (clase de recuperación) — the student attends a group of the same site
     * they are not enrolled in, using a credit from a class the academy cancelled. Only
     * PRESENT / LATE; the credit is consumed.
     */
    makeupCreditId: z.uuid().optional(),
  })
  .strict();

/** A makeup class is an attended class. */
const makeupStatusOk = (v: { makeupCreditId?: string; status: string }) =>
  !v.makeupCreditId || v.status === 'PRESENT' || v.status === 'LATE';
const MAKEUP_STATUS = {
  message: 'a makeup class is recorded as PRESENT or LATE',
  path: ['status'],
};

/** Adds the makeup-status rule to the manual schema (or a variant of it, e.g. offline). */
export function withMakeupRule<T extends z.ZodType<{ makeupCreditId?: string; status: string }>>(
  schema: T,
) {
  return schema.refine(makeupStatusOk, MAKEUP_STATUS);
}

export const AttendanceManualSchema = withMakeupRule(AttendanceManualBaseSchema);
export type AttendanceManualData = z.output<typeof AttendanceManualSchema>;

/** Correction of a record (status and/or note). The reason replaces the note and is audited. */
export const AttendanceCorrectionSchema = z
  .object({ status: z.enum(ATTENDANCE_STATUSES).optional(), notes: ReasonSchema })
  .strict();
export type AttendanceCorrectionData = z.output<typeof AttendanceCorrectionSchema>;

function rangeDays(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
}
const rangeOk = (v: { from?: string; to?: string }) =>
  !v.from || !v.to || (v.from <= v.to && rangeDays(v.from, v.to) < ATTENDANCE_MAX_RANGE_DAYS);
const RANGE = {
  message: `must be on or after from, at most ${ATTENDANCE_MAX_RANGE_DAYS} days`,
  path: ['to'],
};

/** Staff listing. `date` = one day; otherwise `from`/`to` (default: today). */
export const AttendanceListQuerySchema = PageQuerySchema.extend({
  date: IsoDateSchema.optional(),
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
  groupId: z.uuid().optional(),
  studentId: z.uuid().optional(),
  status: z.enum(ATTENDANCE_STATUSES).optional(),
  method: z.enum(ATTENDANCE_METHODS).optional(),
})
  .refine((v) => !v.date || (!v.from && !v.to), {
    message: 'use either date or from/to',
    path: ['date'],
  })
  .refine(rangeOk, RANGE);
export type AttendanceListQuery = z.output<typeof AttendanceListQuerySchema>;

/** History of one student (staff in scope, their guardians, the student). Default: 93 days. */
export const StudentAttendanceQuerySchema = PageQuerySchema.extend({
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
}).refine(rangeOk, RANGE);
export type StudentAttendanceQuery = z.output<typeof StudentAttendanceQuerySchema>;

/** Roll call of one group on one day (scanner screen): who is expected, who came. */
export const AttendanceSessionQuerySchema = z.object({
  groupId: z.uuid(),
  date: IsoDateSchema.optional(),
});
export type AttendanceSessionQuery = z.output<typeof AttendanceSessionQuerySchema>;

export interface CheckInSettings {
  /** Site: scanning opens this many minutes before the start. */
  checkInOpensMinutesBefore: number;
  /** Site: after start + tolerance the student is LATE. */
  lateToleranceMinutes: number;
}

export interface SlotCandidate {
  groupId: string;
  scheduleId: string;
  startTime: string;
  endTime: string;
}

export interface SlotMatch extends SlotCandidate {
  status: 'PRESENT' | 'LATE';
}

/**
 * Slots of today whose check-in window contains `minutes` (minutes since local midnight):
 * `[start − opensBefore, end]`, end included at minute resolution. Sorted by start time.
 * After `start + lateTolerance` the status is LATE.
 */
export function openCheckInSlots(
  slots: readonly SlotCandidate[],
  minutes: number,
  settings: CheckInSettings,
): SlotMatch[] {
  return slots
    .filter((s) => {
      const opens = minutesOfDay(s.startTime) - settings.checkInOpensMinutesBefore;
      return minutes >= opens && minutes <= minutesOfDay(s.endTime);
    })
    .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.groupId.localeCompare(b.groupId))
    .map((s) => ({
      ...s,
      status:
        minutes > minutesOfDay(s.startTime) + settings.lateToleranceMinutes ? 'LATE' : 'PRESENT',
    }));
}

export interface AttendancePersonRef {
  id: string;
  firstName: string;
  lastName: string;
}

export interface AttendanceDto {
  id: string;
  student: AttendancePersonRef;
  site: StudentSiteRef;
  group: { id: string; name: string; category: string | null };
  /** Slot the record belongs to (null for makeup/manual records or a deleted slot). */
  schedule: GroupScheduleDto | null;
  sessionDate: string;
  checkedInAt: string;
  status: AttendanceStatusName;
  method: AttendanceMethodName;
  hadOverdueDebt: boolean;
  capturedOffline: boolean;
  /** Staff only (null for families). */
  notes: string | null;
  /** Staff only (null for families). */
  recordedBy: AttendancePersonRef | null;
  createdAt: string;
  updatedAt: string;
}

/** Overdue = PENDING/PARTIALLY_PAID charges past due date + site grace days (alert only). */
export interface DebtSummaryDto {
  hasOverdue: boolean;
  overdueCharges: number;
  /** Money as a string, PEN. */
  overdueAmount: string;
}

export interface AttendanceScanResultDto {
  /** RECORDED = new row; ALREADY_RECORDED = the student was already checked in (same group/day). */
  result: 'RECORDED' | 'ALREADY_RECORDED';
  attendance: AttendanceDto;
  /** For visual identity check on the scanner. `photoUrl` is short-lived (signed). */
  student: AttendancePersonRef & { photoUrl: string | null };
  debt: DebtSummaryDto;
}

/**
 * B13: why a student has no class at all today (checked before NO_CLASS_NOW). The scanner shows
 * a red alert and never offers a manual record.
 */
export const NO_ENROLLMENT_CODES = [
  'STUDENT_NOT_ENROLLED',
  'ENROLLMENT_PAUSED',
  'STUDENT_ON_LEAVE',
] as const;
export type NoEnrollmentCode = (typeof NO_ENROLLMENT_CODES)[number];

/** Extensions of those 409 problems. */
export interface NoEnrollmentExtensions {
  student: AttendancePersonRef;
  /** STUDENT_NOT_ENROLLED: start of an enrollment still ahead. */
  startsOn?: string;
  /** STUDENT_ON_LEAVE: last day of rest. */
  leaveUntil?: string;
}

/** Extensions of the 409 NO_CLASS_NOW problem (the scanner offers a manual record). */
export interface NoClassNowExtensions {
  student: AttendancePersonRef;
  /** Today's slots of the student's ACTIVE enrollments (may be empty). */
  todaySlots: Array<{ groupId: string; groupName: string; startTime: string; endTime: string }>;
}

export interface AttendanceSessionStudentDto {
  student: AttendancePersonRef;
  /** null = not enrolled on that date (e.g. a makeup class recorded manually). */
  enrollmentStatus: 'ACTIVE' | 'PAUSED' | 'ENDED' | null;
  /** B13: on leave (descanso) that day: not expected, never counted as pending. */
  onLeave: boolean;
  attendance: {
    id: string;
    status: AttendanceStatusName;
    method: AttendanceMethodName;
    checkedInAt: string;
  } | null;
}

export interface AttendanceSessionDto {
  group: { id: string; name: string; category: string | null };
  date: string;
  weekday: WeekdayName;
  schedules: GroupScheduleDto[];
  students: AttendanceSessionStudentDto[];
  summary: Record<AttendanceStatusName | 'PENDING', number>;
}
