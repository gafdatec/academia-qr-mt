import { z } from 'zod';
import { APP_TIMEZONE } from './constants.js';

const LIMA_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Business date (YYYY-MM-DD) in America/Lima for an instant (default: now). */
export function limaToday(now: Date = new Date()): string {
  return LIMA_DATE.format(now);
}

/** Adds whole days to a YYYY-MM-DD date (calendar arithmetic in UTC, no DST issues). */
export function addDaysIso(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Calendar date `YYYY-MM-DD` (a real date: 2026-02-30 is rejected). */
export const IsoDateSchema = z.iso.date({ message: 'must be a date YYYY-MM-DD' });

const LIMA_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: APP_TIMEZONE,
  weekday: 'long',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Mirrors the Prisma `Weekday` enum (ISO order). Re-exported by groups as WEEKDAYS. */
type LimaWeekday =
  | 'MONDAY'
  | 'TUESDAY'
  | 'WEDNESDAY'
  | 'THURSDAY'
  | 'FRIDAY'
  | 'SATURDAY'
  | 'SUNDAY';

export interface LimaClock {
  /** Business date YYYY-MM-DD. */
  date: string;
  weekday: LimaWeekday;
  /** Minutes since local midnight (0–1439), seconds truncated. */
  minutes: number;
}

/** Wall-clock reading in America/Lima for an instant (default: now). */
export function limaClock(now: Date = new Date()): LimaClock {
  const parts = Object.fromEntries(LIMA_PARTS.formatToParts(now).map((p) => [p.type, p.value]));
  return {
    date: limaToday(now),
    weekday: String(parts.weekday).toUpperCase() as LimaWeekday,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

/** Weekday of a YYYY-MM-DD calendar date. */
export function weekdayOf(date: string): LimaWeekday {
  const order: LimaWeekday[] = [
    'SUNDAY',
    'MONDAY',
    'TUESDAY',
    'WEDNESDAY',
    'THURSDAY',
    'FRIDAY',
    'SATURDAY',
  ];
  return order[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? 'MONDAY';
}

/**
 * UTC instant of a Lima wall-clock time on a date (Lima is UTC−5 all year, no DST since 1994).
 */
export function limaInstant(date: string, time: string): Date {
  return new Date(`${date}T${time}:00-05:00`);
}
