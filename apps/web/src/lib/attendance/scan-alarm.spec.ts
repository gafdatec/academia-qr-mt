import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api/errors';
import { scanAlarm } from './scan-alarm';
import { scanFailed } from './scan-outcome';

const student = {
  id: '0190a000-0000-7000-8000-0000000000e1',
  firstName: 'Mateo',
  lastName: 'Quispe',
};
const problem = (code: string, extra: Record<string, unknown> = {}) =>
  new ApiError(409, code as never, {
    problem: { type: 't', title: code, status: 409, code: code as never, requestId: 'r', ...extra },
  });

describe('F16 · scanner red alarm', () => {
  it('the three B13 enrollment codes become a full-screen alarm', () => {
    expect(scanAlarm(scanFailed(problem('STUDENT_NOT_ENROLLED', { student })))).toMatchObject({
      reason: 'not-enrolled',
      title: 'ALUMNO NO MATRICULADO',
      student,
      fromCopy: false,
    });
    expect(scanAlarm(scanFailed(problem('ENROLLMENT_PAUSED', { student })))).toMatchObject({
      reason: 'paused',
      title: 'MATRÍCULA EN PAUSA',
    });
    const leave = scanAlarm(
      scanFailed(problem('STUDENT_ON_LEAVE', { student, leaveUntil: '2026-12-05' })),
    );
    expect(leave).toMatchObject({ reason: 'on-leave', title: 'ALUMNO EN DESCANSO' });
    expect(leave?.message).toMatch(/hasta el 05\/12\/2026/);
  });

  it('other refusals keep the normal card', () => {
    expect(scanAlarm(scanFailed(problem('QR_REVOKED', { student })))).toBeNull();
    expect(scanAlarm(scanFailed(problem('NO_CLASS_NOW', { student })))).toBeNull();
    expect(scanAlarm(null)).toBeNull();
  });

  it('the same alarm from the phone copy (offline)', () => {
    expect(
      scanAlarm({
        kind: 'offline',
        result: { kind: 'refused', reason: 'not-enrolled', student, stored: false },
      }),
    ).toMatchObject({ reason: 'not-enrolled', fromCopy: true, student });
    expect(
      scanAlarm({
        kind: 'offline',
        result: {
          kind: 'refused',
          reason: 'on-leave',
          student,
          until: '2026-12-05',
          stored: false,
        },
      })?.message,
    ).toMatch(/hasta el 05\/12\/2026/);
    expect(
      scanAlarm({
        kind: 'offline',
        result: { kind: 'refused', reason: 'qr-replaced', student, stored: false },
      }),
    ).toBeNull();
  });
});
