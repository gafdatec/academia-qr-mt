import type { AttendancePersonRef, SlotCandidate, WeekdayName } from '@alq/shared';
import { HttpStatus } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import { AppException } from '../../common/errors/app.exception.js';
import { fromDbTime } from '../groups/catalog.db.js';
import type { Tx } from '../people/people.db.js';
import { toDbDate } from '../people/people.mapper.js';
import { inForceWhere, leaveOn } from './enrollment-standing.js';

/** Prisma client or interactive transaction (read helpers work with both). */
type Db = Pick<Tx, 'enrollment' | 'device' | 'attendance'>;

export const qrInvalid = () =>
  new AppException(HttpStatus.BAD_REQUEST, 'QR_INVALID', {
    detail: 'The QR code is not valid.',
  });

export const qrRevoked = (student: AttendancePersonRef) =>
  new AppException(HttpStatus.CONFLICT, 'QR_REVOKED', {
    detail: 'This QR code was replaced by a newer one.',
    extensions: { student },
  });

export const attendanceNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Attendance not found.' });

export const clientRefConflict = () =>
  new AppException(HttpStatus.CONFLICT, 'CLIENT_REF_CONFLICT', {
    detail: 'This clientRef was already used for another attendance.',
  });

export const notEnrolled = (detail: string) =>
  new AppException(HttpStatus.CONFLICT, 'NOT_ENROLLED', { detail });

export interface TodaySlot extends SlotCandidate {
  groupName: string;
}

/**
 * Slots of `weekday` of the student's ACTIVE enrollments at `siteId` that have started by
 * `date`. PAUSED enrollments mean "no class" (B7 triage); inactive or deleted groups too.
 * `capturedAt` (offline sync, B9): an enrollment ENDED after that instant still counts, so a
 * capture taken before the enrollment was closed is not lost (B13: by instant, not by day).
 * Enrollments on leave that day (descanso, B13) have no class.
 */
export async function slotsOn(
  db: Db,
  studentId: string,
  siteId: string,
  date: string,
  weekday: WeekdayName,
  capturedAt: Date | null = null,
): Promise<TodaySlot[]> {
  const day = toDbDate(date);
  const rows = await db.enrollment.findMany({
    where: {
      studentId,
      startDate: { lte: day },
      OR: inForceWhere(capturedAt),
      leaves: { none: leaveOn(day) },
      group: { siteId, status: 'ACTIVE', deletedAt: null },
    },
    select: {
      group: {
        select: {
          id: true,
          name: true,
          schedules: { where: { weekday }, select: { id: true, startTime: true, endTime: true } },
        },
      },
    },
  });
  return rows.flatMap(({ group }) =>
    group.schedules.map((s) => ({
      groupId: group.id,
      groupName: group.name,
      scheduleId: s.id,
      startTime: fromDbTime(s.startTime),
      endTime: fromDbTime(s.endTime),
    })),
  );
}

/**
 * Enrollment of the student in the group that covers `date` (started on or before, not ended
 * before). Null when there is none. Callers treat PAUSED as "no class".
 */
export function coveringEnrollment(db: Db, studentId: string, groupId: string, date: string) {
  const day = toDbDate(date);
  return db.enrollment.findFirst({
    where: {
      studentId,
      groupId,
      startDate: { lte: day },
      OR: [{ endDate: null }, { endDate: { gte: day } }],
    },
    orderBy: { startDate: 'desc' },
    select: {
      id: true,
      status: true,
      endedAt: true,
      leaves: { where: leaveOn(day), select: { endDate: true }, take: 1 },
    },
  });
}

/** The device must be registered to the caller and not revoked (offline scanner, B9). */
export async function assertCallerDevice(db: Db, ctx: AccessContext, deviceId: string) {
  const device = await db.device.findFirst({
    where: { id: deviceId, userId: ctx.userId },
    select: { revokedAt: true },
  });
  if (!device) {
    throw new AppException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', {
      detail: 'The request contains invalid fields.',
      errors: [{ path: 'deviceId', message: 'is not a device registered by you' }],
    });
  }
  if (device.revokedAt) {
    throw new AppException(HttpStatus.FORBIDDEN, 'DEVICE_REVOKED', {
      detail: 'This device was revoked.',
    });
  }
}

/**
 * Serializes attendance writes of one student (two phones scanning the same QR at once):
 * transaction-scoped advisory lock, released at commit/rollback.
 */
export async function lockStudentAttendance(tx: Tx, studentId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('attendance:' || ${studentId}::text, 0))`;
}

/**
 * Is the scanned QR version acceptable? Online: only the current one. Offline (`capturedAt`,
 * B9): also the version right before it when the rotation happened AFTER the capture (the code
 * was valid when it was read).
 */
export function qrVersionAccepted(
  current: { qrVersion: number; qrRotatedAt: Date | null },
  scanned: number,
  capturedAt: Date | null,
): boolean {
  if (scanned === current.qrVersion) return true;
  return (
    capturedAt !== null &&
    scanned === current.qrVersion - 1 &&
    current.qrRotatedAt !== null &&
    current.qrRotatedAt.getTime() > capturedAt.getTime()
  );
}

/**
 * Inside the scan transaction: locks the student row FOR SHARE (a concurrent QR rotation or
 * delete, which lock it FOR UPDATE, waits for this transaction or has already committed) and
 * re-checks what the first, unlocked read saw (B8-01). `capturedAt` = offline capture (B9).
 */
export async function assertStillValid(
  tx: Tx,
  studentId: string,
  qrVersion: number,
  student: AttendancePersonRef,
  capturedAt: Date | null = null,
): Promise<void> {
  const rows = await tx.$queryRaw<
    { qr_version: number; qr_rotated_at: Date | null; status: string; deleted: boolean }[]
  >`
    SELECT qr_version, qr_rotated_at, status::text AS status, deleted_at IS NOT NULL AS deleted
    FROM students WHERE id = ${studentId}::uuid FOR SHARE`;
  const row = rows[0];
  if (!row || row.deleted) {
    throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', {
      detail: 'The student is not registered at this site.',
    });
  }
  const current = { qrVersion: row.qr_version, qrRotatedAt: row.qr_rotated_at };
  if (!qrVersionAccepted(current, qrVersion, capturedAt)) throw qrRevoked(student);
  if (row.status !== 'ACTIVE') {
    throw new AppException(HttpStatus.CONFLICT, 'STUDENT_NOT_ACTIVE', {
      detail: 'The student is not active.',
      extensions: { student },
    });
  }
}
