import { addDaysIso, type DashboardPeriod } from '@alq/shared';

export interface PeriodRange {
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
}

/** Number of days a rolling period covers. */
const DAYS: Record<'today' | '7d' | '30d', number> = { today: 1, '7d': 7, '30d': 30 };

/** Shifts `YYYY-MM-DD` by whole months, keeping the day (clamped to the month length). */
function shiftMonths(date: string, months: number): string {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** Range of `period` ending on `date` and the previous range it is compared with. */
export function periodRange(date: string, period: DashboardPeriod): PeriodRange {
  if (period === '12m') {
    const from = `${shiftMonths(date, -11).slice(0, 7)}-01`;
    return {
      from,
      to: date,
      previousFrom: shiftMonths(from, -12),
      previousTo: addDaysIso(from, -1),
    };
  }
  const days = DAYS[period];
  const from = addDaysIso(date, -(days - 1));
  return {
    from,
    to: date,
    previousFrom: addDaysIso(date, -(2 * days - 1)),
    previousTo: addDaysIso(from, -1),
  };
}

/** 12 `YYYY-MM` strings ending with the month of `date`, oldest first. */
export function months12(date: string): string[] {
  return Array.from({ length: 12 }, (_, i) => shiftMonths(date, i - 11).slice(0, 7));
}

/** Start of the heatmap window: the period start, but never less than 30 days. */
export function heatmapFrom(date: string, period: DashboardPeriod): string {
  const from = periodRange(date, period).from;
  const min = addDaysIso(date, -29);
  return [from, min].sort()[0] ?? min; // ISO dates sort as text
}
