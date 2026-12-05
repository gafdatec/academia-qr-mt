import { z } from 'zod';
import { IsoDateSchema } from './dates.js';

/**
 * Admin dashboard (B12, ARQUITECTURA §9): `GET /dashboard?date` with the active site
 * (`x-site-id`), `reports.read`. Money is always a decimal string in soles.
 */
export const DASHBOARD_MAX_DAYS_BACK = 366;

export const DASHBOARD_PERIODS = ['today', '7d', '30d', '12m'] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];

export const DashboardQuerySchema = z.object({
  date: IsoDateSchema.optional(),
  period: z.enum(DASHBOARD_PERIODS).default('30d'),
});
export type DashboardQuery = z.output<typeof DashboardQuerySchema>;

/** A KPI of the period with the value of the previous (equally long) period. */
export interface Kpi<T> {
  value: T;
  previous: T;
}

export interface DashboardSummary {
  /** Lima business date (YYYY-MM-DD). */
  date: string;
  /**
   * `present` / `late`: attendances recorded that day. `expected`: student + group pairs with an
   * enrollment in force that day (ACTIVE, or ENDED after it), a class on that weekday and no
   * cancellation (paused enrollments have no class).
   */
  attendanceToday: { present: number; late: number; expected: number };
  activeStudents: number;
  /** Students with charges past due + the grace days of their site, and what they owe. */
  overdue: { students: number; amount: string };
  /** VALID payments from the 1st of the month of `date` through `date` (Lima). */
  monthIncome: { amount: string; payments: number };
  /** Attendances (present + late) of the last 7 days, oldest first, ending on `date`. */
  week: { date: string; count: number }[];
  /** Students with the largest overdue debt (alert only: debt never blocks attendance). */
  overdueTop: {
    studentId: string;
    fullName: string;
    siteName: string;
    charges: number;
    amount: string;
  }[];
  /** Selected period (Lima dates) and the previous one it is compared with. */
  period: {
    key: DashboardPeriod;
    from: string;
    to: string;
    previousFrom: string;
    previousTo: string;
  };
  kpis: {
    /** Students alive at the end of `to` vs the end of `previousTo`. */
    students: Kpi<number>;
    /** % (1 decimal) attended / expected over the range; null when nothing was expected. */
    attendanceRate: Kpi<number | null>;
    /** VALID payments with `paid_at` inside the range (decimal string, soles). */
    income: Kpi<string>;
    /** Students whose enrollment date is inside the range. */
    newStudents: Kpi<number>;
    /** Snapshot at `date` (same numbers as `overdue`). */
    overdue: { value: string; students: number; previous: null };
  };
  /** 12 months ending with the month of `date`, oldest first. */
  incomeByMonth: { month: string; billed: string; collected: string }[];
  paymentStatus: { upToDate: number; dueSoon: number; overdue: number };
  /** Open charges due within 7 days (not overdue yet): `total` and the 10 nearest. */
  dueSoon: {
    total: number;
    items: {
      chargeId: string;
      studentId: string;
      fullName: string;
      siteName: string;
      description: string;
      dueDate: string;
      balance: string;
    }[];
  };
  /** 30 days ending on `date`, oldest first. */
  attendanceDaily: { date: string; expected: number; attended: number; rate: number | null }[];
  /** Non-zero cells only: `weekday` 1 (Monday) … 7, `hour` 0-23 (Lima). */
  heatmap: { weekday: number; hour: number; count: number }[];
  occupancy: {
    groupId: string;
    name: string;
    siteName: string;
    capacity: number | null;
    enrolled: number;
    rate: number | null;
  }[];
  /** 12 months ending with the month of `date`, oldest first. */
  movements: { month: string; joined: number; left: number }[];
}
