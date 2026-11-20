import { HttpStatus } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { AppException } from '../../common/errors/app.exception.js';
import { qrVersionAccepted } from '../attendance/attendance-rules.js';
import { classify, correctCapture } from './sync-rules.js';

const NOW = new Date('2026-11-16T23:00:00.000Z');
const HOUR = 3_600_000;

describe('offline clock correction', () => {
  it('adds the batch skew (phone behind → later instant)', () => {
    const at = correctCapture('2026-11-16T20:00:00.000Z', 5 * 60_000, NOW, 72);
    expect(at.toISOString()).toBe('2026-11-16T20:05:00.000Z');
  });

  it('clamps a small future drift to now, refuses beyond the tolerance', () => {
    expect(correctCapture('2026-11-16T23:01:00.000Z', 0, NOW, 72).toISOString()).toBe(
      NOW.toISOString(),
    );
    expect(() => correctCapture('2026-11-16T23:03:00.000Z', 0, NOW, 72)).toThrow(
      expect.objectContaining({ code: 'OFFLINE_CAPTURE_IN_FUTURE' }),
    );
  });

  it('refuses captures older than the max age (after correction)', () => {
    const old = new Date(NOW.getTime() - 73 * HOUR).toISOString();
    expect(() => correctCapture(old, 0, NOW, 72)).toThrow(
      expect.objectContaining({ code: 'OFFLINE_CAPTURE_TOO_OLD' }),
    );
    // The same capture is fine when the phone clock was 2 h behind.
    expect(() => correctCapture(old, 2 * HOUR, NOW, 72)).not.toThrow();
  });
});

describe('offline outcome classification', () => {
  const ex = (status: number, code: ConstructorParameters<typeof AppException>[1], ext = {}) =>
    new AppException(status, code, { detail: code, extensions: ext });

  it('business disagreements are conflicts, with the student when known', () => {
    const student = { id: 's1', firstName: 'Mateo', lastName: 'Quispe', extra: 'x' };
    for (const code of [
      'QR_REVOKED',
      'STUDENT_NOT_ACTIVE',
      'NO_CLASS_NOW',
      'NOT_ENROLLED',
    ] as const) {
      expect(classify(ex(HttpStatus.CONFLICT, code, { student }))).toMatchObject({
        outcome: 'conflict',
        code,
        student: { id: 's1', firstName: 'Mateo', lastName: 'Quispe' },
      });
    }
  });

  it('an existing record of the same day is a duplicate with its id', () => {
    expect(
      classify(ex(HttpStatus.CONFLICT, 'ATTENDANCE_ALREADY_RECORDED', { attendanceId: 'a1' })),
    ).toMatchObject({ outcome: 'duplicate', attendanceId: 'a1', student: null });
  });

  it('invalid, forged, unknown or too old commands are rejected', () => {
    for (const code of [
      'QR_INVALID',
      'NOT_FOUND',
      'VALIDATION_FAILED',
      'CLIENT_REF_CONFLICT',
      'OFFLINE_CAPTURE_TOO_OLD',
    ] as const) {
      expect(classify(ex(HttpStatus.BAD_REQUEST, code))?.outcome).toBe('rejected');
    }
  });

  it('server errors, revoked devices and non-app errors abort the batch (null)', () => {
    expect(classify(ex(HttpStatus.SERVICE_UNAVAILABLE, 'DATABASE_UNAVAILABLE'))).toBeNull();
    expect(classify(ex(HttpStatus.FORBIDDEN, 'DEVICE_REVOKED'))).toBeNull();
    expect(classify(new Error('boom'))).toBeNull();
  });
});

describe('QR version accepted', () => {
  const current = { qrVersion: 3, qrRotatedAt: new Date('2026-11-16T22:00:00.000Z') };

  it('online: only the current version', () => {
    expect(qrVersionAccepted(current, 3, null)).toBe(true);
    expect(qrVersionAccepted(current, 2, null)).toBe(false);
  });

  it('offline: the previous version only if it was rotated after the capture', () => {
    expect(qrVersionAccepted(current, 2, new Date('2026-11-16T21:00:00.000Z'))).toBe(true);
    expect(qrVersionAccepted(current, 2, new Date('2026-11-16T22:30:00.000Z'))).toBe(false);
    expect(qrVersionAccepted(current, 1, new Date('2026-11-16T21:00:00.000Z'))).toBe(false);
    expect(qrVersionAccepted({ qrVersion: 2, qrRotatedAt: null }, 1, new Date())).toBe(false);
  });
});
