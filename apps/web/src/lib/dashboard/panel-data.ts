import { type DashboardPeriod, type DashboardSummary, moneyToCents } from '@alq/shared';

/**
 * F34 · pure helpers of the admin panel: period labels, KPI trends against the previous period,
 * month labels and the "is there anything to draw?" checks of the empty states.
 * Money stays a decimal string; charts get a number only to position marks (never for sums).
 */
export const PERIOD_OPTIONS: { key: DashboardPeriod; label: string }[] = [
  { key: 'today', label: 'Hoy' },
  { key: '7d', label: '7 días' },
  { key: '30d', label: '30 días' },
  { key: '12m', label: '12 meses' },
];

export const COMPARED_WITH: Record<DashboardPeriod, string> = {
  today: 'vs. ayer',
  '7d': 'vs. los 7 días anteriores',
  '30d': 'vs. los 30 días anteriores',
  '12m': 'vs. los 12 meses anteriores',
};

export type TrendDirection = 'up' | 'down' | 'flat';

export interface Trend {
  direction: TrendDirection;
  /** "+3 (6 %)", "+1.5 pts", "+8.3 %", "Sin cambios". */
  text: string;
  /** Spoken form for screen readers ("subió 3", "bajó 1.5 puntos"…). */
  spoken: string;
}

const SIGNED_INTEGER = new Intl.NumberFormat('es-PE', { signDisplay: 'exceptZero' });
const SIGNED_ONE_DECIMAL = new Intl.NumberFormat('es-PE', {
  signDisplay: 'exceptZero',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const ONE_DECIMAL = new Intl.NumberFormat('es-PE', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});
const MONEY = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
const COMPACT_MONEY = new Intl.NumberFormat('es-PE', {
  style: 'currency',
  currency: 'PEN',
  notation: 'compact',
  maximumFractionDigits: 1,
});
const MONTH = new Intl.DateTimeFormat('es-PE', { timeZone: 'UTC', month: 'short' });
const MONTH_YEAR = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'UTC',
  month: 'long',
  year: 'numeric',
});
const DAY_MONTH = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
});

const FLAT: Trend = { direction: 'flat', text: 'Sin cambios', spoken: 'sin cambios' };

const directionOf = (delta: number): TrendDirection =>
  delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';

const verb = (direction: TrendDirection) => (direction === 'up' ? 'subió' : 'bajó');

/** Whole counts: the difference, plus the percentage when there was something before. */
export function countTrend(value: number, previous: number): Trend {
  const delta = value - previous;
  if (delta === 0) return FLAT;
  const direction = directionOf(delta);
  const percent =
    previous > 0 ? ` (${ONE_DECIMAL.format(Math.abs((delta / previous) * 100))} %)` : '';
  return {
    direction,
    text: `${SIGNED_INTEGER.format(delta)}${percent}`,
    spoken: `${verb(direction)} ${Math.abs(delta)}${percent}`,
  };
}

/** Rates (%): the difference in percentage points; null when either period had no classes. */
export function rateTrend(value: number | null, previous: number | null): Trend | null {
  if (value === null || previous === null) return null;
  const delta = Math.round((value - previous) * 10) / 10;
  if (delta === 0) return FLAT;
  const direction = directionOf(delta);
  return {
    direction,
    text: `${SIGNED_ONE_DECIMAL.format(delta)} pts`,
    spoken: `${verb(direction)} ${ONE_DECIMAL.format(Math.abs(delta))} puntos`,
  };
}

/** Money (decimal strings): percentage change, or the amount when the previous period was 0. */
export function moneyTrend(value: string, previous: string): Trend {
  const now = moneyToCents(value);
  const before = moneyToCents(previous);
  const delta = now - before;
  if (delta === 0) return FLAT;
  const direction = directionOf(delta);
  if (before === 0) {
    const amount = MONEY.format(Math.abs(delta) / 100);
    return { direction, text: `+${amount}`, spoken: `${verb(direction)} ${amount}` };
  }
  const percent = Math.round((delta / before) * 1000) / 10;
  return {
    direction,
    text: `${SIGNED_ONE_DECIMAL.format(percent)} %`,
    spoken: `${verb(direction)} ${ONE_DECIMAL.format(Math.abs(percent))} %`,
  };
}

/** "90 %" / "88.5 %" (no sign); "—" when nothing was expected. */
export function formatRate(rate: number | null): string {
  return rate === null ? '—' : `${ONE_DECIMAL.format(rate)} %`;
}

/** Position of a money mark on a chart (display only, never added up). */
export function moneyToNumber(value: string): number {
  return moneyToCents(value) / 100;
}

/** Axis ticks: "S/ 3.2 mil". */
export function formatCompactMoney(value: number): string {
  return COMPACT_MONEY.format(value);
}

/** "2026-11" → "nov." (axis) or "noviembre de 2026" (tooltip, table). */
export function formatMonth(month: string, long = false): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  return long ? MONTH_YEAR.format(date) : MONTH.format(date).replace('.', '');
}

/** "2026-11-09" → "9 nov" (axis). */
export function formatDayMonth(isoDate: string): string {
  return DAY_MONTH.format(new Date(`${isoDate}T00:00:00Z`)).replace('.', '');
}

/* Empty states: a chart with nothing to draw shows a short explanation instead. */

export const hasIncome = (rows: DashboardSummary['incomeByMonth']) =>
  rows.some((row) => moneyToCents(row.billed) > 0 || moneyToCents(row.collected) > 0);

export const hasExpectedClasses = (rows: DashboardSummary['attendanceDaily']) =>
  rows.some((row) => row.expected > 0 || row.attended > 0);

export const hasMovements = (rows: DashboardSummary['movements']) =>
  rows.some((row) => row.joined > 0 || row.left > 0);

export const paymentTotal = (status: DashboardSummary['paymentStatus']) =>
  status.upToDate + status.dueSoon + status.overdue;

/** Integer percentages that add up to 100 (largest remainder), for the payment status bar. */
export function shares(values: number[]): number[] {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total === 0) return values.map(() => 0);
  const raw = values.map((value) => (value / total) * 100);
  const floors = raw.map(Math.floor);
  let left = 100 - floors.reduce((sum, value) => sum + value, 0);
  const order = raw
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest);
  for (const { index } of order) {
    if (left <= 0) break;
    floors[index] = (floors[index] ?? 0) + 1;
    left -= 1;
  }
  return floors;
}

/** Groups by occupancy (fullest first; groups without a capacity at the end, by size). */
export function sortOccupancy(rows: DashboardSummary['occupancy']): DashboardSummary['occupancy'] {
  return [...rows].sort((a, b) => {
    if (a.rate === null && b.rate === null) return b.enrolled - a.enrolled;
    if (a.rate === null) return 1;
    if (b.rate === null) return -1;
    return b.rate - a.rate || b.enrolled - a.enrolled;
  });
}

export const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;
export const WEEKDAYS_LONG = [
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
  'Domingo',
] as const;

export interface HeatmapGrid {
  hours: number[];
  /** `cells[weekday - 1][hour index]` = count. */
  cells: number[][];
  max: number;
}

/** Day × hour grid of the heatmap: only the hours between the first and last with attendance. */
export function heatmapGrid(rows: DashboardSummary['heatmap']): HeatmapGrid | null {
  const used = rows.filter((row) => row.count > 0);
  if (used.length === 0) return null;
  const first = Math.min(...used.map((row) => row.hour));
  const last = Math.max(...used.map((row) => row.hour));
  const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const cells = WEEKDAYS.map(() => hours.map(() => 0));
  for (const row of used) {
    const line = cells[row.weekday - 1];
    if (line) line[row.hour - first] = row.count;
  }
  return { hours, cells, max: Math.max(...used.map((row) => row.count)) };
}

/** 0 (empty) … 5 (busiest): steps of the single-hue heatmap scale. */
export function heatStep(count: number, max: number): number {
  if (count <= 0 || max <= 0) return 0;
  return Math.max(1, Math.ceil((count / max) * 5));
}

/** "06:00" */
export const formatHour = (hour: number) => `${String(hour).padStart(2, '0')}:00`;
