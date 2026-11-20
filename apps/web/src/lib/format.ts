import { APP_TIMEZONE, moneyToCents } from '@alq/shared';

const MONEY = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
const INTEGER = new Intl.NumberFormat('es-PE');
const LONG_DATE = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'UTC', // business dates are calendar dates: never shift them
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const SHORT_WEEKDAY = new Intl.DateTimeFormat('es-PE', { timeZone: 'UTC', weekday: 'short' });
const DATE_TIME = new Intl.DateTimeFormat('es-PE', {
  timeZone: APP_TIMEZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const RELATIVE = new Intl.RelativeTimeFormat('es-PE', { numeric: 'auto' });

/** "1234.50" (API money string, never a float) → "S/ 1,234.50". */
export function formatMoney(value: string): string {
  return MONEY.format(moneyToCents(value) / 100);
}

export function formatCount(value: number): string {
  return INTEGER.format(value);
}

/** "2026-11-09" → "lunes, 9 de noviembre". */
export function formatLongDate(isoDate: string): string {
  return LONG_DATE.format(new Date(`${isoDate}T00:00:00Z`));
}

/** "2026-11-09" → "09/11/2026" (calendar date, never shifted). */
export function formatDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

/** "2026-11-09" → "lun". */
export function formatShortWeekday(isoDate: string): string {
  return SHORT_WEEKDAY.format(new Date(`${isoDate}T00:00:00Z`)).replace('.', '');
}

/** Absolute Lima time, for tooltips and screen readers. */
export function formatDateTime(iso: string): string {
  return DATE_TIME.format(new Date(iso));
}

/** "hace 5 minutos", "ayer"… (falls back to the date after a week). */
export function formatRelative(iso: string, now: Date = new Date()): string {
  const seconds = Math.round((new Date(iso).getTime() - now.getTime()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return 'hace un momento';
  if (abs < 3600) return RELATIVE.format(Math.round(seconds / 60), 'minute');
  if (abs < 86_400) return RELATIVE.format(Math.round(seconds / 3600), 'hour');
  if (abs < 7 * 86_400) return RELATIVE.format(Math.round(seconds / 86_400), 'day');
  return formatDateTime(iso);
}
