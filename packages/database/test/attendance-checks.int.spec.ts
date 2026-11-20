import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectSqlError, inRollback, pgForTests } from './helpers.js';

const CHECK_VIOLATION = '23514';
const INTEGRITY_VIOLATION = '23000';
const UNIQUE_VIOLATION = '23505';

let db: pg.Client;
beforeAll(async () => {
  db = pgForTests();
  await db.connect();
});
afterAll(async () => {
  await db.end();
});

async function fixture() {
  const code = `ZA-${Math.floor(Math.random() * 900 + 100)}`;
  const one = async (sql: string, params: unknown[]) =>
    (await db.query<{ id: string }>(sql, params)).rows[0]?.id ?? '';
  const siteId = await one(
    `INSERT INTO sites (id, code, name, address, district, updated_at)
     VALUES (gen_random_uuid(), $1, 'B8', 'Av. B8 123', 'San Borja', now()) RETURNING id`,
    [code],
  );
  const groupId = await one(
    `INSERT INTO groups (id, site_id, name, updated_at) VALUES (gen_random_uuid(), $1, 'G8', now()) RETURNING id`,
    [siteId],
  );
  const otherGroupId = await one(
    `INSERT INTO groups (id, site_id, name, updated_at) VALUES (gen_random_uuid(), $1, 'G8b', now()) RETURNING id`,
    [siteId],
  );
  const studentId = await one(
    `INSERT INTO students (id, site_id, first_name, last_name, document_number, birth_date, enrollment_date, updated_at)
     VALUES (gen_random_uuid(), $1, 'B8', 'Alumno', '88888888', '2015-01-01', '2026-01-05', now()) RETURNING id`,
    [siteId],
  );
  return { siteId, groupId, otherGroupId, studentId };
}

const insertAttendance = `INSERT INTO attendances
  (id, student_id, site_id, group_id, session_date, checked_in_at, status, method, notes, client_ref, updated_at)
  VALUES (gen_random_uuid(), $1, $2, $3, $4, now(), 'PRESENT', $5, $6, $7, now()) RETURNING id`;

describe('B8 attendance checks', () => {
  it('students: qr_version stays within 1..999999999', async () => {
    await inRollback(db, async () => {
      const { studentId } = await fixture();
      await db.query('UPDATE students SET qr_version = 999999999 WHERE id = $1', [studentId]);
      for (const v of [0, -1, 1_000_000_000]) {
        await expectSqlError(
          db,
          'UPDATE students SET qr_version = $2 WHERE id = $1',
          [studentId, v],
          CHECK_VIOLATION,
        );
      }
    });
  });

  it('attendances: MANUAL needs notes; one per student/group/day; clientRef unique', async () => {
    await inRollback(db, async () => {
      const f = await fixture();
      const ref = '0190f3a2-7c41-7d2e-9a0b-3c4d5e6f7a8b';
      await expectSqlError(
        db,
        insertAttendance,
        [f.studentId, f.siteId, f.groupId, '2026-11-09', 'MANUAL', null, null],
        CHECK_VIOLATION,
      );
      await db.query(insertAttendance, [
        f.studentId,
        f.siteId,
        f.groupId,
        '2026-11-09',
        'QR',
        null,
        ref,
      ]);
      await db.query(insertAttendance, [
        f.studentId,
        f.siteId,
        f.groupId,
        '2026-11-10',
        'MANUAL',
        'Clase de recuperación',
        null,
      ]);
      await expectSqlError(
        db,
        insertAttendance,
        [f.studentId, f.siteId, f.groupId, '2026-11-09', 'QR', null, null],
        UNIQUE_VIOLATION,
      );
      await expectSqlError(
        db,
        insertAttendance,
        [f.studentId, f.siteId, f.otherGroupId, '2026-11-11', 'QR', null, ref],
        UNIQUE_VIOLATION,
      );
    });
  });

  it('attendances: corrections change status/notes only (identity is immutable)', async () => {
    await inRollback(db, async () => {
      const f = await fixture();
      const id = (
        await db.query<{ id: string }>(insertAttendance, [
          f.studentId,
          f.siteId,
          f.groupId,
          '2026-11-09',
          'QR',
          null,
          null,
        ])
      ).rows[0]?.id;
      await db.query(
        `UPDATE attendances SET status = 'EXCUSED', notes = 'Justificado' WHERE id = $1`,
        [id],
      );
      const changes = [
        ['group_id', f.otherGroupId],
        ['session_date', '2026-11-10'],
        ['method', 'MANUAL'],
        ['client_ref', '0190f3a2-7c41-7d2e-9a0b-3c4d5e6f7a8c'],
        ['checked_in_at', '2026-11-09T20:00:00Z'],
      ] as const;
      for (const [column, value] of changes) {
        await expectSqlError(
          db,
          `UPDATE attendances SET ${column} = $2 WHERE id = $1`,
          [id, value],
          INTEGRITY_VIOLATION,
        );
      }
      const row = await db.query('SELECT status, notes FROM attendances WHERE id = $1', [id]);
      expect(row.rows[0]).toEqual({ status: 'EXCUSED', notes: 'Justificado' });
    });
  });
});
