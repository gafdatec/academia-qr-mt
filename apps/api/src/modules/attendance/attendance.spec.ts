import { describe, expect, it } from 'vitest';
import { type AttendanceRow, attendanceSnapshot, toAttendanceDto } from './attendance.mapper.js';

const row: AttendanceRow = {
  id: 'a1',
  studentId: 's1',
  siteId: 'site1',
  groupId: 'g1',
  sessionDate: new Date('2026-11-09T00:00:00.000Z'),
  checkedInAt: new Date('2026-11-09T21:05:00.000Z'),
  status: 'LATE',
  method: 'MANUAL',
  hadOverdueDebt: true,
  capturedOffline: false,
  notes: 'Llegó del colegio',
  createdAt: new Date('2026-11-09T21:05:00.000Z'),
  updatedAt: new Date('2026-11-09T21:05:00.000Z'),
  student: { id: 's1', firstName: 'Mateo', lastName: 'Quispe' },
  site: { id: 'site1', code: 'LIM-01', name: 'Lima' },
  group: { id: 'g1', name: 'Sub-10 A', category: 'Sub-10' },
  groupSchedule: {
    id: 'sc1',
    weekday: 'MONDAY',
    startTime: new Date('1970-01-01T16:00:00.000Z'),
    endTime: new Date('1970-01-01T17:30:00.000Z'),
    location: null,
  },
  recordedBy: { id: 'u1', firstName: 'Ana', lastName: 'Admin' },
};

describe('attendance mapper', () => {
  it('staff see notes and recorder; families do not', () => {
    const staff = toAttendanceDto(row, true);
    expect(staff).toMatchObject({
      sessionDate: '2026-11-09',
      notes: 'Llegó del colegio',
      recordedBy: { id: 'u1' },
      schedule: { startTime: '16:00', endTime: '17:30' },
    });
    const family = toAttendanceDto(row, false);
    expect(family.notes).toBeNull();
    expect(family.recordedBy).toBeNull();
    expect(family.status).toBe('LATE');
  });

  it('audit snapshot has ids and states, no names', () => {
    const snap = attendanceSnapshot(row);
    expect(snap).toEqual({
      studentId: 's1',
      groupId: 'g1',
      sessionDate: '2026-11-09',
      status: 'LATE',
      method: 'MANUAL',
      notes: 'Llegó del colegio',
    });
    expect(JSON.stringify(snap)).not.toContain('Mateo');
  });
});
