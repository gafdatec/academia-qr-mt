import type pg from 'pg';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { expectSqlError, inRollback, pgForTests } from './helpers.js';

const CHECK_VIOLATION = '23514';

let db: pg.Client;
beforeAll(async () => {
  db = pgForTests();
  await db.connect();
});
afterAll(async () => {
  await db.end();
});

async function fixture(): Promise<{ siteId: string; groupId: string; studentId: string }> {
  const code = `ZC-${Math.floor(Math.random() * 900 + 100)}`;
  const site = await db.query<{ id: string }>(
    `INSERT INTO sites (id, code, name, address, district, updated_at)
     VALUES (gen_random_uuid(), $1, 'B7', 'Av. B7 123', 'San Borja', now()) RETURNING id`,
    [code],
  );
  const siteId = site.rows[0]?.id ?? '';
  const group = await db.query<{ id: string }>(
    `INSERT INTO groups (id, site_id, name, updated_at) VALUES (gen_random_uuid(), $1, 'G7', now()) RETURNING id`,
    [siteId],
  );
  const student = await db.query<{ id: string }>(
    `INSERT INTO students (id, site_id, first_name, last_name, document_number, birth_date, enrollment_date, updated_at)
     VALUES (gen_random_uuid(), $1, 'B7', 'Alumno', '77777777', '2015-01-01', '2026-01-05', now()) RETURNING id`,
    [siteId],
  );
  return { siteId, groupId: group.rows[0]?.id ?? '', studentId: student.rows[0]?.id ?? '' };
}

const insertPlan = `INSERT INTO fee_plans (id, site_id, name, amount, billing_mode, due_day, cycle_days, sessions_per_cycle, currency, updated_at)
  VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, now())`;

describe('B7 catalog checks', () => {
  it('fee plans: billing fields must match the billing mode', async () => {
    await inRollback(db, async () => {
      const { siteId } = await fixture();
      // valid shapes
      await db.query(insertPlan, [siteId, 'P1', '120', 'CALENDAR_MONTH', 5, null, null, 'PEN']);
      // B10: ENROLLMENT_CYCLE is monthly (anchored to the enrollment day) → no cycle days.
      await db.query(insertPlan, [
        siteId,
        'P2',
        '120',
        'ENROLLMENT_CYCLE',
        null,
        null,
        null,
        'PEN',
      ]);
      await db.query(insertPlan, [siteId, 'P3', '120', 'SESSION_PACKAGE', null, null, 12, 'PEN']);
      const bad: unknown[][] = [
        ['B1', '120', 'CALENDAR_MONTH', null, null, null, 'PEN'], // no due day
        ['B2', '120', 'CALENDAR_MONTH', 5, 30, null, 'PEN'], // cycle days on calendar month
        ['B3', '120', 'ENROLLMENT_CYCLE', 5, 30, null, 'PEN'], // due day outside calendar month
        ['B4', '120', 'ENROLLMENT_CYCLE', null, 30, null, 'PEN'], // B10: cycle days on monthly
        ['B5', '120', 'SESSION_PACKAGE', null, null, null, 'PEN'], // no sessions
        ['B6', '120', 'ENROLLMENT_CYCLE', null, null, null, 'USD'], // currency
        ['B7', '100000', 'ENROLLMENT_CYCLE', null, null, null, 'PEN'], // amount too high
        ['B8', '120', 'SESSION_PACKAGE', null, 400, 12, 'PEN'], // cycle too long
        ['B9', '120', 'SESSION_PACKAGE', null, null, 101, 'PEN'], // too many sessions
      ];
      for (const row of bad)
        await expectSqlError(db, insertPlan, [siteId, ...row], CHECK_VIOLATION);
    });
  });

  it('group schedules: 15 minutes to 6 hours', async () => {
    await inRollback(db, async () => {
      const { groupId } = await fixture();
      const insert = `INSERT INTO group_schedules (id, group_id, weekday, start_time, end_time, updated_at)
                      VALUES (gen_random_uuid(), $1, 'MONDAY', $2, $3, now())`;
      await db.query(insert, [groupId, '16:00', '17:30']);
      await expectSqlError(db, insert, [groupId, '18:00', '18:10'], CHECK_VIOLATION);
      await expectSqlError(db, insert, [groupId, '06:00', '12:30'], CHECK_VIOLATION);
    });
  });

  it('groups: birth years 1950..2100 and capacity <= 500', async () => {
    await inRollback(db, async () => {
      const { siteId } = await fixture();
      const insert = `INSERT INTO groups (id, site_id, name, min_birth_year, capacity, updated_at)
                      VALUES (gen_random_uuid(), $1, $2, $3, $4, now())`;
      await expectSqlError(db, insert, [siteId, 'X1', 1900, null], CHECK_VIOLATION);
      await expectSqlError(db, insert, [siteId, 'X2', null, 501], CHECK_VIOLATION);
    });
  });

  it('enrollments: ENDED <=> end date; a discount needs a reason and a plan', async () => {
    await inRollback(db, async () => {
      const { siteId, groupId, studentId } = await fixture();
      const plan = await db.query<{ id: string }>(
        `INSERT INTO fee_plans (id, site_id, name, amount, updated_at)
         VALUES (gen_random_uuid(), $1, 'Plan', 100, now()) RETURNING id`,
        [siteId],
      );
      const planId = plan.rows[0]?.id ?? null;
      const insert = `INSERT INTO enrollments (id, student_id, group_id, fee_plan_id, discount_amount, discount_reason, start_date, end_date, status, updated_at)
                      VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, '2026-01-10', $6, $7, now())`;
      const base = [studentId, groupId];
      await expectSqlError(db, insert, [...base, planId, 0, null, null, 'ENDED'], CHECK_VIOLATION);
      await expectSqlError(
        db,
        insert,
        [...base, planId, 0, null, '2026-02-01', 'ACTIVE'],
        CHECK_VIOLATION,
      );
      await expectSqlError(
        db,
        insert,
        [...base, planId, 10, null, null, 'ACTIVE'],
        CHECK_VIOLATION,
      );
      await expectSqlError(
        db,
        insert,
        [...base, null, 10, 'Beca', null, 'ACTIVE'],
        CHECK_VIOLATION,
      );
      await db.query(insert, [...base, planId, 10, 'Beca', null, 'ACTIVE']);
    });
  });
});
