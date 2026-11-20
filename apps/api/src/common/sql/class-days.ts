import { Prisma } from '@alq/database';

/** Prisma `Weekday` names in ISO order (`extract(isodow)` 1 = Monday … 7 = Sunday). */
const ISO_WEEKDAYS = Prisma.raw(
  "ARRAY['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY']",
);

/**
 * True when group `groupId` has a class on `day`: a schedule on that weekday that is not
 * cancelled (a cancellation without schedule covers the whole day; revoked ones do not count).
 * Both arguments are trusted SQL written in code (column references or bound parameters).
 * Shared by the dashboard ("expected" today) and the attendance report (expected sessions).
 */
export function hasClassSql(groupId: Prisma.Sql, day: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`EXISTS (
    SELECT 1 FROM group_schedules gs
    WHERE gs.group_id = ${groupId}
      AND gs.weekday::text = (${ISO_WEEKDAYS})[extract(isodow FROM ${day})::int]
      AND NOT EXISTS (
        SELECT 1 FROM class_cancellations cc
        WHERE cc.group_id = ${groupId} AND cc.session_date = ${day} AND cc.revoked_at IS NULL
          AND (cc.group_schedule_id IS NULL OR cc.group_schedule_id = gs.id)))`;
}

/**
 * Enrollment `e` in force on `day` with classes (decision 19): ACTIVE, or ENDED after that day,
 * between its start and end dates. PAUSED enrollments have no class (decision 9) and keep no
 * pause history, so they never count. Days of a live leave (descanso, B13) have no class.
 */
export function enrollmentOnSql(day: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`(e.status = 'ACTIVE' OR (e.status = 'ENDED' AND e.end_date IS NOT NULL))
    AND e.start_date <= ${day} AND (e.end_date IS NULL OR e.end_date >= ${day})
    AND NOT EXISTS (
      SELECT 1 FROM enrollment_leaves el
      WHERE el.enrollment_id = e.id AND el.cancelled_at IS NULL
        AND el.start_date <= ${day} AND el.end_date >= ${day})`;
}

/**
 * Date of the oldest money still owed on charge `c`: its due date, or the first unpaid part of
 * its payment plan (B13, SQL function `charge_next_due`, the single source of the rule).
 */
export const chargeNextDueSql: Prisma.Sql = Prisma.sql`charge_next_due(c.id, c.amount - c.discount, c.amount_paid, c.due_date)`;

/** Overdue charge `c` (open, oldest money owed + grace of its site < today); `JOIN sites cs`. */
export function chargeOverdueSql(today: string): Prisma.Sql {
  return Prisma.sql`c.status IN ('PENDING', 'PARTIALLY_PAID')
    AND ${chargeNextDueSql} + cs.payment_grace_days < ${today}::date`;
}

/**
 * Money of charge `c` already overdue today: the whole balance, or with a payment plan only the
 * parts whose date passed (B13, `charge_overdue_amount`). Needs `JOIN sites cs`.
 */
export function chargeOverdueAmountSql(today: string): Prisma.Sql {
  return Prisma.sql`charge_overdue_amount(c.id, c.amount - c.discount, c.amount_paid, c.due_date,
    ${today}::date - cs.payment_grace_days)`;
}
