import {
  type AttendanceStatusName,
  addDaysIso,
  type CalendarEntryDto,
  type CalendarMakeupDto,
  type StudentCalendarDto,
  type StudentCalendarSummaryDto,
  weekdayOf,
} from '@alq/shared';

/** Pure data the calendar is built from (all dates `YYYY-MM-DD`, times `HH:MM`). */
export interface CalendarEnrollment {
  groupId: string;
  groupName: string;
  status: 'ACTIVE' | 'PAUSED' | 'ENDED';
  startDate: string;
  endDate: string | null;
  /** Live (not cancelled) leaves of this enrollment. */
  leaves: { startDate: string; endDate: string }[];
  slots: { id: string; weekday: string; startTime: string }[];
}

export interface CalendarCancellation {
  groupId: string;
  /** null = the whole day. */
  groupScheduleId: string | null;
  sessionDate: string;
  reason: string;
}

export interface CalendarAttendance {
  id: string;
  groupId: string;
  groupName: string;
  sessionDate: string;
  status: AttendanceStatusName;
}

export interface CalendarCredit {
  id: string;
  cancelledOn: string;
  groupName: string;
  reason: string;
  expiresOn: string;
  usedAttendanceId: string | null;
  /** session_date of the attendance that consumed it. */
  usedOn: string | null;
}

export interface CalendarInput {
  studentId: string;
  month: string;
  today: string;
  enrollments: CalendarEnrollment[];
  cancellations: CalendarCancellation[];
  attendances: CalendarAttendance[];
  credits: CalendarCredit[];
}

/** Every day `YYYY-MM-DD` of a `YYYY-MM` month. */
export function daysOfMonth(month: string): string[] {
  const first = `${month}-01`;
  const days: string[] = [];
  for (let d = first; d.startsWith(month); d = addDaysIso(d, 1)) days.push(d);
  return days;
}

const COUNTED = ['PRESENT', 'LATE', 'EXCUSED', 'ABSENT'] as const;

/** Does the enrollment hold classes on `date`? PAUSED never counts (decision 9). */
function countsOn(e: CalendarEnrollment, date: string): boolean {
  const live = e.status === 'ACTIVE' || (e.status === 'ENDED' && e.endDate !== null);
  return live && e.startDate <= date && (e.endDate === null || e.endDate >= date);
}

/** Builds the monthly calendar of a student. No I/O: every rule lives here. */
export function buildStudentCalendar(input: CalendarInput): StudentCalendarDto {
  const { today } = input;
  const days = daysOfMonth(input.month).map((date) => ({
    date,
    entries: dayEntries(input, date),
  }));
  return {
    studentId: input.studentId,
    month: input.month,
    today,
    days,
    summary: summarize(days.flatMap((d) => d.entries)),
    makeups: makeupList(input),
  };
}

function dayEntries(input: CalendarInput, date: string): CalendarEntryDto[] {
  const weekday = weekdayOf(date);
  const entries = new Map<string, CalendarEntryDto>();
  const byGroup = new Map<string, CalendarEnrollment[]>();
  for (const e of input.enrollments) {
    if (!countsOn(e, date)) continue;
    byGroup.set(e.groupId, [...(byGroup.get(e.groupId) ?? []), e]);
  }
  for (const [groupId, list] of byGroup) {
    const slots = list[0]?.slots.filter((s) => s.weekday === weekday) ?? [];
    if (slots.length === 0) continue;
    const startTime = slots.map((s) => s.startTime).sort()[0] ?? null;
    const groupName = list[0]?.groupName ?? '';
    const base = { groupId, groupName, startTime };
    const cancels = input.cancellations.filter(
      (c) => c.groupId === groupId && c.sessionDate === date,
    );
    const wholeDay = cancels.find((c) => c.groupScheduleId === null);
    const allSlots = slots.every((s) => cancels.some((c) => c.groupScheduleId === s.id));
    if (wholeDay || allSlots) {
      const reason = (wholeDay ?? cancels[0])?.reason;
      entries.set(groupId, { ...base, kind: 'CANCELLED', ...(reason ? { reason } : {}) });
      continue;
    }
    const onLeave = list.every((e) =>
      e.leaves.some((l) => l.startDate <= date && l.endDate >= date),
    );
    if (onLeave) {
      entries.set(groupId, { ...base, kind: 'LEAVE' });
      continue;
    }
    const record = input.attendances.find((a) => a.groupId === groupId && a.sessionDate === date);
    if (record) entries.set(groupId, { ...base, kind: record.status });
    else entries.set(groupId, { ...base, kind: date >= input.today ? 'SCHEDULED' : 'ABSENT' });
  }
  const makeupIds = new Set(input.credits.map((c) => c.usedAttendanceId).filter(Boolean));
  for (const a of input.attendances) {
    if (a.sessionDate !== date || entries.has(a.groupId)) continue;
    entries.set(a.groupId, {
      groupId: a.groupId,
      groupName: a.groupName,
      startTime: null,
      kind: makeupIds.has(a.id) ? 'MAKEUP' : 'EXTRA',
    });
  }
  return [...entries.values()].sort(
    (x, y) =>
      (x.startTime ?? '99:99').localeCompare(y.startTime ?? '99:99') ||
      x.groupName.localeCompare(y.groupName) ||
      x.groupId.localeCompare(y.groupId),
  );
}

function summarize(entries: CalendarEntryDto[]): StudentCalendarSummaryDto {
  const count = (kind: CalendarEntryDto['kind']) => entries.filter((e) => e.kind === kind).length;
  const present = count('PRESENT');
  const late = count('LATE');
  const absent = count('ABSENT');
  const excused = count('EXCUSED');
  const expected = COUNTED.reduce((n, k) => n + count(k), 0);
  return {
    expected,
    present,
    late,
    absent,
    excused,
    makeup: count('MAKEUP'),
    leave: count('LEAVE'),
    cancelled: count('CANCELLED'),
    rate: expected === 0 ? null : Math.round(((present + late) * 1000) / expected) / 10,
  };
}

function makeupList(input: CalendarInput): CalendarMakeupDto[] {
  const { month, today } = input;
  return input.credits
    .filter((c) => {
      const used = c.usedAttendanceId !== null;
      return (
        c.cancelledOn.startsWith(month) ||
        (c.usedOn?.startsWith(month) ?? false) ||
        (!used && c.expiresOn >= today)
      );
    })
    .map((c) => ({
      id: c.id,
      cancelledOn: c.cancelledOn,
      groupName: c.groupName,
      reason: c.reason,
      expiresOn: c.expiresOn,
      status: (c.usedAttendanceId !== null
        ? 'USED'
        : c.expiresOn < today
          ? 'EXPIRED'
          : 'AVAILABLE') as CalendarMakeupDto['status'],
      usedOn: c.usedOn,
    }))
    .sort((a, b) => a.cancelledOn.localeCompare(b.cancelledOn) || a.id.localeCompare(b.id));
}
