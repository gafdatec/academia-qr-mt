import type pg from 'pg';
import { afterAll, beforeAll, describe, it } from 'vitest';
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

async function fixture(): Promise<{
  siteId: string;
  studentId: string;
  groupId: string;
  userId: string;
}> {
  const site = await db.query<{ id: string }>(
    `INSERT INTO sites (id, code, name, address, district, updated_at)
     VALUES (gen_random_uuid(), 'TT-01', 'Test', 'Addr', 'Lima', now()) RETURNING id`,
  );
  const siteId = site.rows[0]?.id ?? '';
  const student = await db.query<{ id: string }>(
    `INSERT INTO students (id, site_id, first_name, last_name, document_number, birth_date, enrollment_date, updated_at)
     VALUES (gen_random_uuid(), $1, 'Ana', 'Test', '71234567', '2015-01-01', '2026-01-10', now()) RETURNING id`,
    [siteId],
  );
  const group = await db.query<{ id: string }>(
    `INSERT INTO groups (id, site_id, name, updated_at) VALUES (gen_random_uuid(), $1, 'G', now()) RETURNING id`,
    [siteId],
  );
  const user = await db.query<{ id: string }>(
    `INSERT INTO users (id, username, password_hash, role, first_name, last_name, updated_at)
     VALUES (gen_random_uuid(), 'staff.test', 'x', 'SITE_ADMIN', 'S', 'T', now()) RETURNING id`,
  );
  return {
    siteId,
    studentId: student.rows[0]?.id ?? '',
    groupId: group.rows[0]?.id ?? '',
    userId: user.rows[0]?.id ?? '',
  };
}

describe('integrity constraints (raw SQL migration)', () => {
  it('rejects malformed DNI and birth date after enrollment', async () => {
    await inRollback(db, async () => {
      const { siteId } = await fixture();
      const insert = `INSERT INTO students (id, site_id, first_name, last_name, document_number, birth_date, enrollment_date, updated_at)
                      VALUES (gen_random_uuid(), $1, 'X', 'Y', $2, $3, '2026-01-10', now())`;
      await expectSqlError(db, insert, [siteId, '1234567', '2015-01-01'], CHECK_VIOLATION);
      await expectSqlError(db, insert, [siteId, '1234567A', '2015-01-01'], CHECK_VIOLATION);
      await expectSqlError(db, insert, [siteId, '79999999', '2026-02-01'], CHECK_VIOLATION);
    });
  });

  it('rejects guardians with uppercase email or invalid phone', async () => {
    await inRollback(db, async () => {
      const insert = `INSERT INTO guardians (id, first_name, last_name, document_number, phone, email, updated_at)
                      VALUES (gen_random_uuid(), 'A', 'B', '41234567', $1, $2, now())`;
      await expectSqlError(db, insert, ['+51900000009', 'Mixed@Example.com'], CHECK_VIOLATION);
      await expectSqlError(db, insert, ['abc', 'ok@example.com'], CHECK_VIOLATION);
    });
  });

  it('allows only one OPEN (ACTIVE/PAUSED) enrollment per student and group (B7 partial unique)', async () => {
    await inRollback(db, async () => {
      const { studentId, groupId } = await fixture();
      const insert = `INSERT INTO enrollments (id, student_id, group_id, start_date, end_date, status, updated_at)
                      VALUES (gen_random_uuid(), $1, $2, '2026-01-10', $3, $4, now())`;
      await db.query(insert, [studentId, groupId, null, 'ACTIVE']);
      await db.query(insert, [studentId, groupId, '2026-02-10', 'ENDED']); // history is fine
      await expectSqlError(db, insert, [studentId, groupId, null, 'ACTIVE'], UNIQUE_VIOLATION);
      await expectSqlError(db, insert, [studentId, groupId, null, 'PAUSED'], UNIQUE_VIOLATION);
    });
  });

  it('rejects discount greater than amount and non-positive payments', async () => {
    await inRollback(db, async () => {
      const { siteId, studentId, userId } = await fixture();
      await expectSqlError(
        db,
        `INSERT INTO charges (id, student_id, site_id, description, amount, discount, due_date, updated_at)
         VALUES (gen_random_uuid(), $1, $2, 'x', 100, 120, '2026-02-01', now())`,
        [studentId, siteId],
        CHECK_VIOLATION,
      );
      await expectSqlError(
        db,
        `INSERT INTO payments (id, student_id, site_id, receipt_number, amount, method, paid_at, registered_by_id, updated_at)
         VALUES (gen_random_uuid(), $1, $2, 'T-01-000001', 0, 'CASH', now(), $3, now())`,
        [studentId, siteId, userId],
        CHECK_VIOLATION,
      );
    });
  });

  it('requires voided_at exactly when a payment is VOIDED', async () => {
    await inRollback(db, async () => {
      const { siteId, studentId, userId } = await fixture();
      const insert = `INSERT INTO payments (id, student_id, site_id, receipt_number, amount, method, paid_at, registered_by_id, status, voided_at, updated_at)
                      VALUES (gen_random_uuid(), $1, $2, $3, 10, 'CASH', now(), $4, $5, $6, now())`;
      await expectSqlError(
        db,
        insert,
        [studentId, siteId, 'T-01-000002', userId, 'VOIDED', null],
        CHECK_VIOLATION,
      );
      await expectSqlError(
        db,
        insert,
        [studentId, siteId, 'T-01-000003', userId, 'VALID', new Date()],
        CHECK_VIOLATION,
      );
    });
  });

  it('rejects schedules that end before they start', async () => {
    await inRollback(db, async () => {
      const { groupId } = await fixture();
      await expectSqlError(
        db,
        `INSERT INTO group_schedules (id, group_id, weekday, start_time, end_time, updated_at)
         VALUES (gen_random_uuid(), $1, 'MONDAY', '17:00', '16:00', now())`,
        [groupId],
        CHECK_VIOLATION,
      );
    });
  });
});
