import {
  ATTENDANCE_REPORT_MAX_DAYS,
  addDaysIso,
  PAYMENTS_REPORT_MAX_DAYS,
  reportRangeDays,
} from '@alq/shared';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export { ATTENDANCE_REPORT_MAX_DAYS, PAYMENTS_REPORT_MAX_DAYS };

/** First day of the month of a `YYYY-MM-DD` date. */
export function monthStart(date: string): string {
  return `${date.slice(0, 8)}01`;
}

/** Default range of the dated reports: from the 1st of this month through today (Lima). */
export function defaultRange(today: string): { from: string; to: string } {
  return { from: monthStart(today), to: today };
}

/** Last N days through today, both included ("Últimos 7 días"). */
export function lastDays(today: string, days: number): { from: string; to: string } {
  return { from: addDaysIso(today, -(days - 1)), to: today };
}

/**
 * Same checks as the API (`checkRange`), in Spanish, before any request: both dates complete,
 * ordered and at most `maxDays` days. `null` = the range is valid.
 */
export function rangeError(from: string, to: string, maxDays: number): string | null {
  if (!ISO.test(from) || !ISO.test(to)) return 'Elige las dos fechas.';
  if (from > to) return 'La fecha "Hasta" debe ser igual o posterior a "Desde".';
  if (reportRangeDays(from, to) > maxDays) {
    return `El rango puede cubrir como máximo ${maxDays} días.`;
  }
  return null;
}
