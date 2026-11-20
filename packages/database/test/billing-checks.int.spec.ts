import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectSqlError, inRollback, pgForTests } from './helpers.js';

const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';

let db: pg.Client;
beforeAll(async () => {
  db = pgForTests();
  await db.connect();
});
afterAll(async () => {
  await db.end();
});

const one = async (sql: string, params: unknown[] = []): Promise<string> =>
  (await db.query<{ id: string }>(sql, params)).rows[0]?.id ?? '';

async function fixture() {
  const siteId = await one(
    `INSERT INTO sites (id, code, name, address, district, updated_at)
     VALUES (gen_random_uuid(), $1, 'B10', 'Av. B10 123', 'San Borja', now()) RETURNING id`,
    [`ZB-${Math.floor(Math.random() * 900 + 100)}`],
  );
  const groupId = await one(
    `INSERT INTO groups (id, site_id, name, updated_at) VALUES (gen_random_uuid(), $1, 'G10', now()) RETURNING id`,
    [siteId],
  );
  const student = (dni: string) =>
    one(
      `INSERT INTO students (id, site_id, first_name, last_name, document_number, birth_date, enrollment_date, updated_at)
       VALUES (gen_random_uuid(), $1, 'B10', 'Alumno', $2, '2015-01-01', '2026-01-05', now()) RETURNING id`,
      [siteId, dni],
    );
  const userId = await one(
    `INSERT INTO users (id, username, password_hash, role, first_name, last_name, updated_at)
     VALUES (gen_random_uuid(), $1, 'x', 'SITE_ADMIN', 'B10', 'Admin', now()) RETURNING id`,
    [`b10-${Math.random()}@test.local`],
  );
  return {
    siteId,
    groupId,
    studentA: await student('71000001'),
    studentB: await student('71000002'),
    userId,
  };
}

const insertCharge = `INSERT INTO charges (id, student_id, site_id, description, amount, discount, amount_paid, status, due_date, waived_at, waived_reason, updated_at)
  VALUES (gen_random_uuid(), $1, $2, 'Cargo', $3, $4, $5, $6, '2026-11-15', $7, $8, now()) RETURNING id`;

describe('B10 billing checks', () => {
  it('enrollments: anchor defaults to the start date; one kind of discount, with a reason', async () => {
    await inRollback(db, async () => {
      const { groupId, studentA } = await fixture();
      const insert = `INSERT INTO enrollments (id, student_id, group_id, start_date, discount_amount, discount_percent, discount_reason, billing_anchor_date, updated_at)
        VALUES (gen_random_uuid(), $1, $2, '2026-11-15', $3, $4, $5, $6, now()) RETURNING billing_anchor_date::text AS d`;
      const { rows } = await db.query<{ d: string }>(insert, [studentA, groupId, 0, 0, null, null]);
      expect(rows[0]?.d).toBe('2026-11-15');
      await db.query(`UPDATE enrollments SET status = 'ENDED', end_date = '2026-11-20'`);
      await expectSqlError(db, insert, [studentA, groupId, 10, 20, 'Beca', null], CHECK_VIOLATION);
      await expectSqlError(db, insert, [studentA, groupId, 0, 101, 'Beca', null], CHECK_VIOLATION);
      await expectSqlError(db, insert, [studentA, groupId, 0, 20, null, null], CHECK_VIOLATION);
      await expectSqlError(
        db,
        insert,
        [studentA, groupId, 0, 0, null, '2026-11-14'],
        CHECK_VIOLATION,
      );
    });
  });

  it('charges: amount_paid and status always agree; waivers carry their reason', async () => {
    await inRollback(db, async () => {
      const { siteId, studentA } = await fixture();
      const ok = (amount: string, discount: string, paid: string, status: string) =>
        db.query(insertCharge, [studentA, siteId, amount, discount, paid, status, null, null]);
      await ok('170', '34', '0', 'PENDING');
      await ok('170', '34', '100', 'PARTIALLY_PAID');
      await ok('170', '34', '136', 'PAID');
      await db.query(insertCharge, [studentA, siteId, '170', '0', '50', 'WAIVED', 'now()', 'Beca']);
      const bad: unknown[][] = [
        ['170', '34', '137', 'PAID', null, null], // paid above the net amount
        ['170', '0', '10', 'PENDING', null, null],
        ['170', '0', '0', 'PARTIALLY_PAID', null, null],
        ['170', '0', '100', 'PAID', null, null],
        ['170', '0', '0', 'WAIVED', null, null], // waived without when/why
        ['170', '0', '0', 'PENDING', 'now()', 'Beca'], // waiver data on an open charge
        ['100000', '0', '0', 'PENDING', null, null],
      ];
      for (const row of bad) {
        await expectSqlError(db, insertCharge, [studentA, siteId, ...row], CHECK_VIOLATION);
      }
    });
  });

  it('allocations: same student and never above the payment amount (trigger)', async () => {
    await inRollback(db, async () => {
      const { siteId, studentA, studentB, userId } = await fixture();
      const charge = (student: string) =>
        one(insertCharge, [student, siteId, '170', '0', '0', 'PENDING', null, null]);
      const [ca, ca2, cb] = [
        await charge(studentA),
        await charge(studentA),
        await charge(studentB),
      ];
      const payment = await one(
        `INSERT INTO payments (id, student_id, site_id, receipt_number, amount, method, paid_at, registered_by_id, updated_at)
         VALUES (gen_random_uuid(), $1, $2, $3, 200, 'CASH', now(), $4, now()) RETURNING id`,
        [studentA, siteId, `ZB-${Math.random()}`.slice(0, 30), userId],
      );
      const alloc = `INSERT INTO payment_allocations (id, payment_id, charge_id, amount) VALUES (gen_random_uuid(), $1, $2, $3)`;
      await db.query(alloc, [payment, ca, '170']);
      await expectSqlError(db, alloc, [payment, ca2, '31'], CHECK_VIOLATION); // 201 > 200
      await db.query(alloc, [payment, ca2, '30']);
      await expectSqlError(db, alloc, [payment, cb, '0.01'], CHECK_VIOLATION); // other student
      await expectSqlError(
        db,
        `INSERT INTO payments (id, student_id, site_id, receipt_number, amount, currency, method, paid_at, registered_by_id, updated_at)
         VALUES (gen_random_uuid(), $1, $2, 'ZB-USD', 10, 'USD', 'CASH', now(), $3, now())`,
        [studentA, siteId, userId],
        CHECK_VIOLATION,
      );
    });
  });

  it('class cancellations: one live per group/day/slot; makeup credits used ⇔ attendance', async () => {
    await inRollback(db, async () => {
      const { siteId, groupId, studentA } = await fixture();
      const cancel = `INSERT INTO class_cancellations (id, site_id, group_id, session_date, reason, updated_at)
        VALUES (gen_random_uuid(), $1, $2, '2026-11-16', 'Lluvia', now()) RETURNING id`;
      const id = await one(cancel, [siteId, groupId]);
      await expectSqlError(db, cancel, [siteId, groupId], UNIQUE_VIOLATION);
      await db.query(
        `UPDATE class_cancellations SET revoked_at = now(), revoke_reason = 'Se jugó' WHERE id = $1`,
        [id],
      );
      const again = await one(cancel, [siteId, groupId]); // the revoked one no longer counts
      await expectSqlError(
        db,
        `UPDATE class_cancellations SET revoked_at = now() WHERE id = $1`,
        [again],
        CHECK_VIOLATION,
      );
      const credit = `INSERT INTO makeup_credits (id, student_id, site_id, cancellation_id, expires_on, used_at, revoked_at, updated_at)
        VALUES (gen_random_uuid(), $1, $2, $3, '2026-12-16', $4, $5, now())`;
      await db.query(credit, [studentA, siteId, again, null, null]);
      await expectSqlError(db, credit, [studentA, siteId, again, null, null], UNIQUE_VIOLATION);
      await expectSqlError(db, credit, [studentA, siteId, id, 'now()', null], CHECK_VIOLATION);
      const rls = await db.query<{ t: string }>(
        `SELECT relname AS t FROM pg_class WHERE relname IN ('class_cancellations', 'makeup_credits') AND relrowsecurity`,
      );
      expect(rls.rows.map((r) => r.t).sort()).toEqual(['class_cancellations', 'makeup_credits']);
    });
  });
});
