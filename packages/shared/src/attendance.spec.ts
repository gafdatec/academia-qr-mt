import { describe, expect, it } from 'vitest';
import {
  AttendanceCorrectionSchema,
  AttendanceListQuerySchema,
  AttendanceManualSchema,
  AttendanceScanSchema,
  openCheckInSlots,
  StudentAttendanceQuerySchema,
} from './attendance.js';
import { limaClock, limaInstant, weekdayOf } from './dates.js';

const V7 = '0190f3a2-7c41-7d2e-9a0b-3c4d5e6f7a8b';
const V4 = '9b2c6f0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const settings = { checkInOpensMinutesBefore: 30, lateToleranceMinutes: 15 };
const slot = (groupId: string, startTime: string, endTime: string) => ({
  groupId,
  scheduleId: `${groupId}-s`,
  startTime,
  endTime,
});
const at = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

describe('openCheckInSlots', () => {
  const a = slot('a', '16:00', '17:00');

  it('window = [start - opensBefore, end]; LATE after start + tolerance', () => {
    expect(openCheckInSlots([a], at('15:29'), settings)).toEqual([]);
    expect(openCheckInSlots([a], at('15:30'), settings)[0]?.status).toBe('PRESENT');
    expect(openCheckInSlots([a], at('16:15'), settings)[0]?.status).toBe('PRESENT');
    expect(openCheckInSlots([a], at('16:16'), settings)[0]?.status).toBe('LATE');
    expect(openCheckInSlots([a], at('17:00'), settings)[0]?.status).toBe('LATE');
    expect(openCheckInSlots([a], at('17:01'), settings)).toEqual([]);
  });

  it('back-to-back slots: both open in the overlap, sorted by start', () => {
    const b = slot('b', '17:00', '18:00');
    expect(openCheckInSlots([b, a], at('16:45'), settings).map((s) => s.groupId)).toEqual([
      'a',
      'b',
    ]);
    expect(openCheckInSlots([b, a], at('17:05'), settings).map((s) => s.groupId)).toEqual(['b']);
  });

  it('opening before midnight is clamped naturally (early slot)', () => {
    const early = slot('e', '00:10', '01:00');
    expect(openCheckInSlots([early], 0, settings)[0]?.status).toBe('PRESENT');
  });
});

describe('Lima clock helpers', () => {
  it('limaClock reads date, weekday and minutes in UTC-5', () => {
    // 2026-11-09 is a Monday. 02:30Z = 21:30 of Sunday 08 in Lima.
    expect(limaClock(new Date('2026-11-09T02:30:00Z'))).toEqual({
      date: '2026-11-08',
      weekday: 'SUNDAY',
      minutes: 21 * 60 + 30,
    });
    expect(limaClock(new Date('2026-11-09T21:05:59Z'))).toEqual({
      date: '2026-11-09',
      weekday: 'MONDAY',
      minutes: 16 * 60 + 5,
    });
    expect(limaClock(new Date('2026-11-09T05:00:00Z')).minutes).toBe(0);
  });

  it('weekdayOf and limaInstant', () => {
    expect(weekdayOf('2026-11-09')).toBe('MONDAY');
    expect(weekdayOf('2026-11-15')).toBe('SUNDAY');
    expect(limaInstant('2026-11-09', '16:00').toISOString()).toBe('2026-11-09T21:00:00.000Z');
  });
});

describe('attendance schemas', () => {
  it('scan: clientRef must be a UUID v7, strict, qr length capped', () => {
    expect(AttendanceScanSchema.safeParse({ qr: 'x', clientRef: V7 }).success).toBe(true);
    expect(AttendanceScanSchema.safeParse({ qr: 'x', clientRef: V4 }).success).toBe(false);
    expect(AttendanceScanSchema.safeParse({ qr: 'x'.repeat(200), clientRef: V7 }).success).toBe(
      false,
    );
    expect(AttendanceScanSchema.safeParse({ qr: 'x', clientRef: V7, studentId: V4 }).success).toBe(
      false,
    );
  });

  it('manual: reason required, status enum, strict', () => {
    const base = { studentId: V4, groupId: V4, status: 'EXCUSED', clientRef: V7 };
    expect(AttendanceManualSchema.safeParse(base).success).toBe(false);
    expect(AttendanceManualSchema.safeParse({ ...base, notes: 'Cita médica' }).success).toBe(true);
    expect(
      AttendanceManualSchema.safeParse({ ...base, notes: 'ok ok', status: 'GONE' }).success,
    ).toBe(false);
    expect(
      AttendanceManualSchema.safeParse({ ...base, notes: 'ok ok', method: 'QR' }).success,
    ).toBe(false);
  });

  it('correction: reason required, status optional', () => {
    expect(AttendanceCorrectionSchema.safeParse({ status: 'PRESENT' }).success).toBe(false);
    expect(AttendanceCorrectionSchema.safeParse({ notes: 'Llegó a tiempo' }).success).toBe(true);
  });

  it('list: date xor range, range ordered and bounded', () => {
    expect(AttendanceListQuerySchema.safeParse({ date: '2026-11-09' }).success).toBe(true);
    expect(
      AttendanceListQuerySchema.safeParse({ date: '2026-11-09', from: '2026-11-01' }).success,
    ).toBe(false);
    expect(
      AttendanceListQuerySchema.safeParse({ from: '2026-11-09', to: '2026-11-01' }).success,
    ).toBe(false);
    expect(
      AttendanceListQuerySchema.safeParse({ from: '2026-01-01', to: '2026-12-31' }).success,
    ).toBe(false);
    expect(
      StudentAttendanceQuerySchema.safeParse({ from: '2026-09-01', to: '2026-11-30' }).success,
    ).toBe(true);
  });
});
