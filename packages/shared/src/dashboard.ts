import { z } from 'zod';
import { IsoDateSchema } from './dates.js';

/**
 * Admin dashboard (B12, ARQUITECTURA §9): `GET /dashboard?date` with the active site
 * (`x-site-id`), `reports.read`. Money is always a decimal string in soles.
 */
export const DASHBOARD_MAX_DAYS_BACK = 366;

export const DashboardQuerySchema = z.object({ date: IsoDateSchema.optional() });
export type DashboardQuery = z.output<typeof DashboardQuerySchema>;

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
}
