import {
  addDaysIso,
  type CalendarDayDto,
  type CalendarEntryKind,
  type CalendarMakeupStatus,
  STUDENT_CALENDAR_MONTHS_AHEAD,
  STUDENT_CALENDAR_MONTHS_BACK,
} from '@alq/shared';

/**
 * F35 · helpers of the student's monthly calendar (B35 `GET /students/:id/calendar`). Months are
 * `YYYY-MM` and days `YYYY-MM-DD` calendar dates (never shifted by time zones).
 */

export const CALENDAR_KIND_LABELS: Record<CalendarEntryKind, string> = {
  PRESENT: 'Presente',
  LATE: 'Tardanza',
  EXCUSED: 'Justificada',
  ABSENT: 'Falta',
  MAKEUP: 'Recuperación',
  LEAVE: 'Descanso',
  CANCELLED: 'Cancelada',
  SCHEDULED: 'Programada',
  EXTRA: 'Clase extra',
};

/** One letter per kind: the calendar never tells a status by its color alone. */
export const CALENDAR_KIND_LETTERS: Record<CalendarEntryKind, string> = {
  PRESENT: 'P',
  LATE: 'T',
  EXCUSED: 'J',
  ABSENT: 'F',
  MAKEUP: 'R',
  LEAVE: 'D',
  CANCELLED: 'C',
  SCHEDULED: '',
  EXTRA: 'E',
};

/** Chip classes (solid tokens carry white text at >= 4.5:1 in both themes). */
export const CALENDAR_KIND_CHIPS: Record<CalendarEntryKind, string> = {
  PRESENT: 'bg-success-solid text-white',
  LATE: 'bg-warning-solid text-white',
  EXCUSED: 'bg-info-solid text-white',
  ABSENT: 'bg-danger-solid text-white',
  MAKEUP: 'bg-primary text-on-primary',
  LEAVE: 'bg-mist text-muted ring-1 ring-field',
  CANCELLED: 'bg-mist text-muted ring-1 ring-field line-through',
  SCHEDULED: 'border border-dashed border-field',
  EXTRA: 'bg-success-soft text-success ring-1 ring-success',
};

/** Legend order: what happened first, then what did not count, then what is still to come. */
export const CALENDAR_LEGEND: readonly CalendarEntryKind[] = [
  'PRESENT',
  'LATE',
  'ABSENT',
  'EXCUSED',
  'MAKEUP',
  'EXTRA',
  'LEAVE',
  'CANCELLED',
  'SCHEDULED',
];

export const MAKEUP_STATUS_LABELS: Record<CalendarMakeupStatus, string> = {
  AVAILABLE: 'Disponible',
  USED: 'Usada',
  EXPIRED: 'Vencida',
};

export const MAKEUP_STATUS_TONES = {
  AVAILABLE: 'success',
  USED: 'neutral',
  EXPIRED: 'muted',
} as const satisfies Record<CalendarMakeupStatus, 'success' | 'neutral' | 'muted'>;

/** "2026-12-05" → "2026-12". */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

/** "2026-12" + 1 → "2027-01"; "2026-01" − 1 → "2025-12". */
export function shiftMonth(month: string, delta: number): string {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  const index = year * 12 + (mon - 1) + delta;
  const nextYear = Math.floor(index / 12);
  const nextMonth = (index % 12) + 1;
  return `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}`;
}

/** Months the API answers, counted from the current Lima month (B35: −36 … +3). */
export function calendarRange(today: string): { min: string; max: string } {
  const current = monthOf(today);
  return {
    min: shiftMonth(current, -STUDENT_CALENDAR_MONTHS_BACK),
    max: shiftMonth(current, STUDENT_CALENDAR_MONTHS_AHEAD),
  };
}

/** ISO weekday (1 = Monday … 7 = Sunday) of a calendar date. */
export function isoWeekday(date: string): number {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Days of a month (from the API) in weeks starting on Monday; `null` pads the edges. */
export function monthWeeks<T extends { date: string }>(days: readonly T[]): (T | null)[][] {
  const first = days[0];
  if (!first) return [];
  const cells: (T | null)[] = [
    ...Array.from({ length: isoWeekday(first.date) - 1 }, () => null),
    ...days,
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (T | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Day to show first: today when it is in the month, else the first day with classes, else day 1. */
export function defaultDay(days: readonly CalendarDayDto[], today: string): string | null {
  if (days.some((d) => d.date === today)) return today;
  return (days.find((d) => d.entries.length > 0) ?? days[0])?.date ?? null;
}

/**
 * Keyboard moves inside the month grid (WAI-ARIA date grid): arrows by day and week, Home/End
 * to the edges of the week, PageUp/PageDown by month (the caller changes the month). The result
 * is clamped to the month; `null` when the key is not a grid key.
 */
export function gridMove(
  key: string,
  date: string,
  days: readonly { date: string }[],
): { date: string } | { month: -1 | 1 } | null {
  const step: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -7,
    ArrowDown: 7,
    Home: 1 - isoWeekday(date),
    End: 7 - isoWeekday(date),
  };
  if (key === 'PageUp') return { month: -1 };
  if (key === 'PageDown') return { month: 1 };
  const delta = step[key];
  if (delta === undefined) return null;
  const first = days[0]?.date;
  const last = days[days.length - 1]?.date;
  if (!first || !last) return null;
  const next = addDaysIso(date, delta);
  if (next < first) return { date: first };
  if (next > last) return { date: last };
  return { date: next };
}

const MONTH_TITLE = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'UTC',
  month: 'long',
  year: 'numeric',
});

/** "2026-12" → "Diciembre 2026". */
export function formatMonthTitle(month: string): string {
  const parts = MONTH_TITLE.formatToParts(new Date(`${month}-01T00:00:00Z`));
  const name = parts.find((p) => p.type === 'month')?.value ?? month;
  const year = parts.find((p) => p.type === 'year')?.value ?? '';
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${year}`.trim();
}

const RATE = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 1 });

/** 85.7 → "85.7 %"; the API already rounds to one decimal. */
export function formatRate(rate: number): string {
  return `${RATE.format(rate)} %`;
}

/** "16:00" or null → text for a class line. */
export function entryTime(startTime: string | null): string {
  return startTime ?? 'Sin horario';
}
