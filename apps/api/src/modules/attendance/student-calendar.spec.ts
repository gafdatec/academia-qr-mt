import { describe, expect, it } from 'vitest';
import {
  buildStudentCalendar,
  type CalendarEnrollment,
  type CalendarInput,
  daysOfMonth,
} from './student-calendar.js';

// 2030-03: Monday the 4th, 11th, 18th, 25th.
const MONDAYS = ['2030-03-04', '2030-03-11', '2030-03-18', '2030-03-25'];

const enrollment = (over: Partial<CalendarEnrollment> = {}): CalendarEnrollment => ({
  groupId: 'g1',
  groupName: 'Sub 10',
  status: 'ACTIVE',
  startDate: '2030-01-01',
  endDate: null,
  leaves: [],
  slots: [{ id: 's1', weekday: 'MONDAY', startTime: '16:00' }],
  ...over,
});

const input = (over: Partial<CalendarInput> = {}): CalendarInput => ({
  studentId: 'st',
  month: '2030-03',
  today: '2030-03-20',
  enrollments: [enrollment()],
  cancellations: [],
  attendances: [],
  credits: [],
  ...over,
});

const kinds = (i: CalendarInput) =>
  Object.fromEntries(
    buildStudentCalendar(i).days.map((d) => [d.date, d.entries.map((e) => e.kind)]),
  );

describe('buildStudentCalendar', () => {
  it('lists every day of the month; days without class have no entries', () => {
    expect(daysOfMonth('2030-02')).toHaveLength(28);
    const cal = buildStudentCalendar(input());
    expect(cal.days).toHaveLength(31);
    expect(cal.days[0]).toEqual({ date: '2030-03-01', entries: [] });
    expect(cal.days[3]?.entries[0]).toMatchObject({
      groupId: 'g1',
      groupName: 'Sub 10',
      startTime: '16:00',
    });
  });

  it('past class without record is ABSENT, future and today without record are SCHEDULED', () => {
    const k = kinds(input({ today: '2030-03-18' }));
    expect([k['2030-03-04'], k['2030-03-11'], k['2030-03-18'], k['2030-03-25']]).toEqual([
      ['ABSENT'],
      ['ABSENT'],
      ['SCHEDULED'],
      ['SCHEDULED'],
    ]);
  });

  it('uses the attendance status when there is a record', () => {
    const rec = (id: string, d: string, status: 'PRESENT' | 'LATE' | 'EXCUSED' | 'ABSENT') => ({
      id,
      groupId: 'g1',
      groupName: 'Sub 10',
      sessionDate: d,
      status,
    });
    const k = kinds(
      input({
        today: '2030-03-18',
        attendances: [
          rec('a1', '2030-03-04', 'PRESENT'),
          rec('a2', '2030-03-11', 'LATE'),
          rec('a3', '2030-03-18', 'EXCUSED'),
        ],
      }),
    );
    expect([k['2030-03-04'], k['2030-03-11'], k['2030-03-18']]).toEqual([
      ['PRESENT'],
      ['LATE'],
      ['EXCUSED'],
    ]);
  });

  it('a whole-day cancellation is CANCELLED with its reason and beats leave and attendance', () => {
    const cal = buildStudentCalendar(
      input({
        enrollments: [enrollment({ leaves: [{ startDate: '2030-03-01', endDate: '2030-03-31' }] })],
        cancellations: [
          { groupId: 'g1', groupScheduleId: null, sessionDate: '2030-03-04', reason: 'Lluvia' },
        ],
        attendances: [
          {
            id: 'a',
            groupId: 'g1',
            groupName: 'Sub 10',
            sessionDate: '2030-03-04',
            status: 'PRESENT',
          },
        ],
      }),
    );
    expect(cal.days[3]?.entries).toEqual([
      {
        groupId: 'g1',
        groupName: 'Sub 10',
        startTime: '16:00',
        kind: 'CANCELLED',
        reason: 'Lluvia',
      },
    ]);
    expect(cal.days[10]?.entries[0]?.kind).toBe('LEAVE');
    expect(cal.summary).toMatchObject({ cancelled: 1, leave: 3, expected: 0, rate: null });
  });

  it('two slots with one cancelled is not CANCELLED; both cancelled is', () => {
    const slots = [
      { id: 's1', weekday: 'MONDAY', startTime: '18:00' },
      { id: 's2', weekday: 'MONDAY', startTime: '16:00' },
    ];
    const e = enrollment({ slots });
    const one = buildStudentCalendar(
      input({
        enrollments: [e],
        cancellations: [
          { groupId: 'g1', groupScheduleId: 's1', sessionDate: '2030-03-04', reason: 'x' },
        ],
      }),
    );
    expect(one.days[3]?.entries).toHaveLength(1);
    expect(one.days[3]?.entries[0]).toMatchObject({ kind: 'ABSENT', startTime: '16:00' });
    const both = buildStudentCalendar(
      input({
        enrollments: [e],
        cancellations: [
          { groupId: 'g1', groupScheduleId: 's1', sessionDate: '2030-03-04', reason: 'x' },
          { groupId: 'g1', groupScheduleId: 's2', sessionDate: '2030-03-04', reason: 'y' },
        ],
      }),
    );
    expect(both.days[3]?.entries[0]?.kind).toBe('CANCELLED');
  });

  it('a leave covers only its days', () => {
    const k = kinds(
      input({
        enrollments: [enrollment({ leaves: [{ startDate: '2030-03-10', endDate: '2030-03-17' }] })],
      }),
    );
    expect([k['2030-03-04'], k['2030-03-11'], k['2030-03-18']]).toEqual([
      ['ABSENT'],
      ['LEAVE'],
      ['ABSENT'],
    ]);
  });

  it('ignores PAUSED enrollments and ENDED ones after end_date or without end_date', () => {
    expect(kinds(input({ enrollments: [enrollment({ status: 'PAUSED' })] }))['2030-03-04']).toEqual(
      [],
    );
    const ended = enrollment({ status: 'ENDED', endDate: '2030-03-10' });
    const k = kinds(input({ enrollments: [ended] }));
    expect([k['2030-03-04'], k['2030-03-11']]).toEqual([['ABSENT'], []]);
    expect(
      kinds(input({ enrollments: [enrollment({ status: 'ENDED', endDate: null })] }))['2030-03-04'],
    ).toEqual([]);
    expect(
      kinds(input({ enrollments: [enrollment({ startDate: '2030-03-05' })] }))['2030-03-04'],
    ).toEqual([]);
  });

  it('records outside any expected class are MAKEUP when a credit used them, else EXTRA', () => {
    const rec = (id: string, d: string) => ({
      id,
      groupId: 'g2',
      groupName: 'Sub 12',
      sessionDate: d,
      status: 'PRESENT' as const,
    });
    const cal = buildStudentCalendar(
      input({
        attendances: [rec('a1', '2030-03-06'), rec('a2', '2030-03-07')],
        credits: [
          {
            id: 'c1',
            cancelledOn: '2030-03-04',
            groupName: 'Sub 10',
            reason: 'Lluvia',
            expiresOn: '2030-04-03',
            usedAttendanceId: 'a1',
            usedOn: '2030-03-06',
          },
        ],
      }),
    );
    expect(cal.days[5]?.entries[0]).toMatchObject({ kind: 'MAKEUP', groupName: 'Sub 12' });
    expect(cal.days[6]?.entries[0]?.kind).toBe('EXTRA');
    expect(cal.summary).toMatchObject({ makeup: 1, expected: 3 });
  });

  it('summary counts and rate', () => {
    const rec = (id: string, d: string, status: 'PRESENT' | 'LATE') => ({
      id,
      groupId: 'g1',
      groupName: 'Sub 10',
      sessionDate: d,
      status,
    });
    const cal = buildStudentCalendar(
      input({
        today: '2030-03-25',
        attendances: [rec('a', '2030-03-04', 'PRESENT'), rec('b', '2030-03-11', 'LATE')],
      }),
    );
    // 4th present, 11th late, 18th absent, 25th (today) scheduled.
    expect(cal.summary).toEqual({
      expected: 3,
      present: 1,
      late: 1,
      absent: 1,
      excused: 0,
      makeup: 0,
      leave: 0,
      cancelled: 0,
      rate: 66.7,
    });
    expect(buildStudentCalendar(input({ enrollments: [] })).summary.rate).toBeNull();
    expect(MONDAYS).toHaveLength(4);
  });

  it('makeup list: status, month filter and order', () => {
    const credit = (id: string, over: Record<string, unknown>) => ({
      id,
      cancelledOn: '2030-03-04',
      groupName: 'Sub 10',
      reason: 'Lluvia',
      expiresOn: '2030-04-03',
      usedAttendanceId: null,
      usedOn: null,
      ...over,
    });
    const cal = buildStudentCalendar(
      input({
        credits: [
          credit('b', { cancelledOn: '2030-03-11' }),
          credit('a', {}),
          credit('used', { usedAttendanceId: 'x', usedOn: '2030-03-12' }),
          credit('expired', { cancelledOn: '2030-03-01', expiresOn: '2030-03-10' }),
          credit('old', { cancelledOn: '2029-01-01', expiresOn: '2029-02-01' }),
          credit('open-later', { cancelledOn: '2030-02-20', expiresOn: '2030-03-30' }),
        ],
      }),
    );
    expect(cal.makeups.map((m) => [m.id, m.status])).toEqual([
      ['open-later', 'AVAILABLE'],
      ['expired', 'EXPIRED'],
      ['a', 'AVAILABLE'],
      ['used', 'USED'],
      ['b', 'AVAILABLE'],
    ]);
  });
});
