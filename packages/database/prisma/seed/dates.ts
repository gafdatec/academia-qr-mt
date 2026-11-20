// B2 · Date/money helpers for the seed (business dates in America/Lima)
const LIMA_OFFSET_HOURS = 5;

export function limaToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(now);
}
/** `@db.Date` value for an ISO date (UTC midnight). */
export const day = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);
export const iso = (d: Date): string => d.toISOString().slice(0, 10);
export const addDays = (isoDate: string, n: number): string => {
  const d = day(isoDate);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};
export const diffDays = (a: string, b: string): number =>
  Math.round((day(a).getTime() - day(b).getTime()) / 86_400_000);
/** `@db.Time(0)` value. */
export const time = (hhmm: string): Date => new Date(`1970-01-01T${hhmm}:00.000Z`);
/** Lima wall-clock time on a business date -> UTC instant. */
export const limaInstant = (isoDate: string, hhmm: string, plusMinutes = 0): Date => {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  const d = day(isoDate);
  d.setUTCHours(h + LIMA_OFFSET_HOURS, m + plusMinutes, 0, 0);
  return d;
};
export const WEEKDAYS = [
  'SUNDAY',
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const money = (cents: number): string => (cents / 100).toFixed(2);

/** Same rule as `@alq/shared` addMonthsClamped (B10): keeps the anchor day, clamped. */
export const addMonthsClamped = (anchor: string, months: number): string => {
  const [y = 0, m = 1, d = 1] = anchor.split('-').map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
};
