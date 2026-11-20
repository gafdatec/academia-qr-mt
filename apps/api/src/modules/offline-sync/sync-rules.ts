import {
  type AttendancePersonRef,
  type ErrorCode,
  OFFLINE_FUTURE_TOLERANCE_SECONDS,
  type OfflineOutcome,
} from '@alq/shared';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';

/**
 * Corrects a phone timestamp with the batch skew (`serverNow − deviceNow`, ARQUITECTURA §7.6)
 * and enforces the age window: older than `maxAgeHours` → OFFLINE_CAPTURE_TOO_OLD; more than
 * {@link OFFLINE_FUTURE_TOLERANCE_SECONDS} ahead of the server → OFFLINE_CAPTURE_IN_FUTURE;
 * slightly ahead (network latency, rounding) is clamped to `serverNow`.
 */
export function correctCapture(
  capturedAt: string,
  skewMs: number,
  serverNow: Date,
  maxAgeHours: number,
): Date {
  const at = Date.parse(capturedAt) + skewMs;
  const now = serverNow.getTime();
  if (at > now + OFFLINE_FUTURE_TOLERANCE_SECONDS * 1000) {
    throw new AppException(HttpStatus.UNPROCESSABLE_ENTITY, 'OFFLINE_CAPTURE_IN_FUTURE', {
      detail: 'The capture time is in the future, even after correcting the device clock.',
    });
  }
  if (now - at > maxAgeHours * 3_600_000) {
    throw new AppException(HttpStatus.UNPROCESSABLE_ENTITY, 'OFFLINE_CAPTURE_TOO_OLD', {
      detail: `The capture is older than ${maxAgeHours} hours.`,
    });
  }
  return new Date(Math.min(at, now));
}

/** Business disagreements the admin can resolve (conflicts tray); everything else is final. */
const CONFLICT_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  'QR_REVOKED',
  'STUDENT_NOT_ACTIVE',
  'NO_CLASS_NOW',
  'NOT_ENROLLED',
  // B13: no enrollment in force at the capture instant (ended, paused, on leave).
  'STUDENT_NOT_ENROLLED',
  'ENROLLMENT_PAUSED',
  'STUDENT_ON_LEAVE',
  'GROUP_NOT_ACTIVE',
  // B10: the makeup credit was used, revoked or expired meanwhile.
  'MAKEUP_CREDIT_UNAVAILABLE',
]);

export interface Classified {
  outcome: Exclude<OfflineOutcome, 'applied'>;
  code: ErrorCode;
  detail: string | null;
  student: AttendancePersonRef | null;
  /** ATTENDANCE_ALREADY_RECORDED: the record that already exists. */
  attendanceId: string | null;
}

function personOf(value: unknown): AttendancePersonRef | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  return typeof v.id === 'string' &&
    typeof v.firstName === 'string' &&
    typeof v.lastName === 'string'
    ? { id: v.id, firstName: v.firstName, lastName: v.lastName }
    : null;
}

/**
 * Maps a refusal of one command to its outcome. Only 4xx {@link AppException}s are expected
 * here: anything else (database down, bug) returns null and the caller aborts the batch with a
 * 5xx so the phone retries it later (idempotent: applied commands come back as duplicates).
 */
export function classify(error: unknown): Classified | null {
  if (!(error instanceof AppException) || error.getStatus() >= 500) return null;
  // A revoked device mid-batch must stop the whole batch (403), not mark commands rejected.
  if (error.code === 'DEVICE_REVOKED') return null;
  const ext = error.extensions ?? {};
  const attendanceId = typeof ext.attendanceId === 'string' ? ext.attendanceId : null;
  const outcome =
    error.code === 'ATTENDANCE_ALREADY_RECORDED'
      ? 'duplicate'
      : CONFLICT_CODES.has(error.code)
        ? 'conflict'
        : 'rejected';
  return {
    outcome,
    code: error.code,
    detail: error.detail ?? null,
    student: personOf(ext.student),
    attendanceId,
  };
}
