// B34 · Showcase attendance (pure): the scheduled classes of the last ATTENDANCE_DAYS, attended
// with the student's own rate; today only the classes that already started. An absence has no
// row (as in the base seed); cancelled classes and days on leave are skipped.
import { addDays, day, limaInstant, WEEKDAYS, type Weekday } from '../dates.js';
import { owedOn, type PlannedCycle } from './billing.js';
import type { PlannedStudent } from './plan.js';
import type { Rng } from './random.js';

export const ATTENDANCE_DAYS = 120;
const LATE_SHARE = 0.08;
const MANUAL_SHARE = 0.05;

export interface PlannedAttendance {
  sessionDate: string;
  weekday: Weekday;
  checkedInAt: Date;
  status: 'PRESENT' | 'LATE';
  method: 'QR' | 'MANUAL';
  hadOverdueDebt: boolean;
}

export interface AttendanceContext {
  today: string;
  now: Date;
  /** Weekday -> class start (HH:mm) of the student's group. */
  schedules: Map<Weekday, string>;
  /** Session dates cancelled for the group. */
  cancelled: Set<string>;
  /** Leave of the student, if any (both ends included). */
  leave: { start: string; end: string } | null;
}

export function planAttendance(
  rng: Rng,
  student: PlannedStudent,
  cycles: PlannedCycle[],
  ctx: AttendanceContext,
): PlannedAttendance[] {
  const rows: PlannedAttendance[] = [];
  for (let offset = -ATTENDANCE_DAYS; offset <= 0; offset++) {
    const sessionDate = addDays(ctx.today, offset);
    if (sessionDate < student.startDate) continue;
    if (student.endDate && sessionDate > student.endDate) break;
    const weekday = WEEKDAYS[day(sessionDate).getUTCDay()];
    const start = weekday ? ctx.schedules.get(weekday) : undefined;
    if (!weekday || !start || ctx.cancelled.has(sessionDate)) continue;
    if (ctx.leave && sessionDate >= ctx.leave.start && sessionDate <= ctx.leave.end) continue;
    if (!rng.chance(student.attendanceRate)) continue;
    const late = rng.chance(LATE_SHARE);
    const checkedInAt = limaInstant(sessionDate, start, late ? rng.int(16, 30) : rng.int(-15, 5));
    if (checkedInAt.getTime() > ctx.now.getTime()) continue; // today's class has not started yet
    rows.push({
      sessionDate,
      weekday,
      checkedInAt,
      status: late ? 'LATE' : 'PRESENT',
      method: rng.chance(MANUAL_SHARE) ? 'MANUAL' : 'QR',
      hadOverdueDebt: owedOn(cycles, sessionDate),
    });
  }
  return rows;
}
