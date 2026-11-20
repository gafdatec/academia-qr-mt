import { type AttendanceStatusName, addDaysIso, weekdayOf } from '@alq/shared';

/**
 * Month calendar of the family portal (pure helpers; months are `YYYY-MM`, days are Lima
 * business dates `YYYY-MM-DD`: plain strings, never shifted by a time zone).
 */
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export function monthOf(date: string): string {
  return date.slice(0, 7);
}

function parts(month: string): [number, number] {
  if (!MONTH.test(month)) throw new Error(`invalid month "${month}"`);
  return [Number(month.slice(0, 4)), Number(month.slice(5, 7))];
}

export function shiftMonth(month: string, delta: number): string {
  const [year, m] = parts(month);
  const index = year * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** First and last day of the month (28–31 days: always inside the API's 93-day range). */
export function monthRange(month: string): { from: string; to: string } {
  parts(month);
  const from = `${month}-01`;
  return { from, to: addDaysIso(`${shiftMonth(month, 1)}-01`, -1) };
}

const LABEL = new Intl.DateTimeFormat('es-PE', { timeZone: 'UTC', month: 'long', year: 'numeric' });

/** "2026-11" → "noviembre de 2026". */
export function monthLabel(month: string): string {
  parts(month);
  return LABEL.format(new Date(`${month}-01T00:00:00Z`));
}

const MONDAY_FIRST = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
] as const;

/** Weeks of the month, Monday first; `null` pads the days of the neighbouring months. */
export function monthGrid(month: string): (string | null)[][] {
  const { from, to } = monthRange(month);
  const lead = MONDAY_FIRST.indexOf(weekdayOf(from));
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let day = from; day <= to; day = addDaysIso(day, 1)) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Worst news first: a day with two classes shows the status the family must notice. */
const PRIORITY: readonly AttendanceStatusName[] = ['ABSENT', 'LATE', 'EXCUSED', 'PRESENT'];

/** One status per day for the calendar cell. */
export function dayStatuses(
  records: readonly { sessionDate: string; status: AttendanceStatusName }[],
): Map<string, AttendanceStatusName> {
  const days = new Map<string, AttendanceStatusName>();
  for (const record of records) {
    const current = days.get(record.sessionDate);
    if (!current || PRIORITY.indexOf(record.status) < PRIORITY.indexOf(current)) {
      days.set(record.sessionDate, record.status);
    }
  }
  return days;
}

export function countStatuses(
  records: readonly { status: AttendanceStatusName }[],
): Record<AttendanceStatusName, number> {
  const counts: Record<AttendanceStatusName, number> = {
    PRESENT: 0,
    LATE: 0,
    EXCUSED: 0,
    ABSENT: 0,
  };
  for (const record of records) counts[record.status] += 1;
  return counts;
}

/** How far back the calendar goes (the API keeps everything; the portal shows one year). */
export const CALENDAR_MONTHS_BACK = 12;

/** Oldest month the calendar opens: the enrollment month, at most a year back. */
export function firstCalendarMonth(today: string, enrollmentDate: string): string {
  const oldest = shiftMonth(monthOf(today), -CALENDAR_MONTHS_BACK);
  const enrolled = monthOf(enrollmentDate);
  return enrolled.localeCompare(oldest) > 0 ? enrolled : oldest;
}
