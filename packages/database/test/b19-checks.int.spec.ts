import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectSqlError, inRollback, pgForTests } from './helpers.js';

const CHECK_VIOLATION = '23514';
const INSUFFICIENT_PRIVILEGE = '42501';
const MARKER = '{"redacted": "retention"}';

let db: pg.Client;
beforeAll(async () => {
  db = pgForTests();
  await db.connect();
});
afterAll(async () => {
  await db.end();
});

async function student(status = 'ACTIVE'): Promise<string> {
  const code = `ZR-${Math.floor(Math.random() * 900 + 100)}`;
  const site = await db.query<{ id: string }>(
    `INSERT INTO sites (id, code, name, address, district, updated_at)
     VALUES (gen_random_uuid(), $1, 'B19', 'Av. B19 123', 'San Borja', now()) RETURNING id`,
    [code],
  );
  const id = crypto.randomUUID();
  await db.query(
    `INSERT INTO students (id, site_id, first_name, last_name, document_number, birth_date,
       enrollment_date, status, updated_at)
     VALUES ($1, $2, 'B19', 'Alumno', $3, '2015-01-01', '2026-01-05', $4, now())`,
    [id, site.rows[0]?.id, `7${Math.floor(Math.random() * 9_000_000 + 1_000_000)}`, status],
  );
  return id;
}

const row = async (id: string) =>
  (
    await db.query<{ left_at: Date | null; purge_notice_at: Date | null }>(
      'SELECT left_at, purge_notice_at FROM students WHERE id = $1',
      [id],
    )
  ).rows[0];

describe('B19 · retention (raw SQL)', () => {
  it('left_at: first departure is kept; a live, non-withdrawn student clears it and the notice', async () => {
    await inRollback(db, async () => {
      const active = await student();
      expect((await row(active))?.left_at).toBeNull();
      const created = await student('WITHDRAWN');
      expect((await row(created))?.left_at).not.toBeNull();

      await db.query(
        `UPDATE students SET left_at = '2024-01-10', purge_notice_at = now() WHERE id = $1`,
        [created],
      );
      // Deleting later keeps the withdrawal date (first departure).
      await db.query('UPDATE students SET deleted_at = now() WHERE id = $1', [created]);
      expect((await row(created))?.left_at?.toISOString()).toBe('2024-01-10T00:00:00.000Z');
      // Restored but still withdrawn: the count goes on.
      await db.query('UPDATE students SET deleted_at = NULL WHERE id = $1', [created]);
      expect((await row(created))?.left_at).not.toBeNull();
      // Reactivated: the count and the notice are cancelled.
      await db.query(`UPDATE students SET status = 'ACTIVE' WHERE id = $1`, [created]);
      expect(await row(created)).toEqual({ left_at: null, purge_notice_at: null });

      // Deleted without being withdrawn: left_at = deleted_at.
      await db.query(`UPDATE students SET deleted_at = '2025-03-01T10:00:00Z' WHERE id = $1`, [
        active,
      ]);
      expect((await row(active))?.left_at?.toISOString()).toBe('2025-03-01T10:00:00.000Z');
    });
  });

  it('CHECKs: no notice on a live student; anonymized rows are deleted, withdrawn, without photo or notes', async () => {
    await inRollback(db, async () => {
      const id = await student();
      // A live student never keeps a notice (the trigger clears it).
      await db.query('UPDATE students SET purge_notice_at = now() WHERE id = $1', [id]);
      expect((await row(id))?.purge_notice_at).toBeNull();
      await expectSqlError(
        db,
        `UPDATE students SET status = 'WITHDRAWN', anonymized_at = now() WHERE id = $1`,
        [id],
        CHECK_VIOLATION,
      );
      await db.query(
        `UPDATE students SET status = 'WITHDRAWN', deleted_at = now(), anonymized_at = now() WHERE id = $1`,
        [id],
      );
    });
  });

  it('an anonymized student or guardian can never be restored', async () => {
    await inRollback(db, async () => {
      const id = await student('WITHDRAWN');
      await db.query(
        'UPDATE students SET deleted_at = now(), anonymized_at = now() WHERE id = $1',
        [id],
      );
      await expectSqlError(
        db,
        'UPDATE students SET deleted_at = NULL WHERE id = $1',
        [id],
        CHECK_VIOLATION,
      );
      await expectSqlError(
        db,
        'UPDATE students SET anonymized_at = NULL WHERE id = $1',
        [id],
        CHECK_VIOLATION,
      );
      await db.query(`UPDATE students SET first_name = 'Alumno' WHERE id = $1`, [id]);

      const g = crypto.randomUUID();
      await db.query(
        `INSERT INTO guardians (id, first_name, last_name, document_type, document_number, phone, email,
           updated_at, deleted_at, anonymized_at)
         VALUES ($1, 'Apoderado', 'Anonimizado', 'OTHER', $2, '999999999', 'x@invalid', now(), now(), now())`,
        [g, `X${g.replaceAll('-', '').slice(-19).toUpperCase()}`],
      );
      await expectSqlError(
        db,
        'UPDATE guardians SET deleted_at = NULL WHERE id = $1',
        [g],
        CHECK_VIOLATION,
      );
      await expectSqlError(
        db,
        `UPDATE guardians SET address = 'Av. 1' WHERE id = $1`,
        [g],
        CHECK_VIOLATION,
      );
    });
  });

  it('payments: payer snapshot is an object; clearing removes it and the notes', async () => {
    await inRollback(db, async () => {
      const id = await student('WITHDRAWN');
      const user = await db.query<{ id: string }>(
        `INSERT INTO users (id, username, password_hash, role, first_name, last_name, updated_at)
         VALUES (gen_random_uuid(), $1, 'x', 'SITE_ADMIN', 'B19', 'Staff', now()) RETURNING id`,
        [`b19-${crypto.randomUUID()}`],
      );
      const insert = `INSERT INTO payments (id, student_id, site_id, receipt_number, amount, method,
          paid_at, registered_by_id, updated_at, notes, payer_snapshot, payer_cleared_at)
        SELECT gen_random_uuid(), s.id, s.site_id, $2, 50, 'CASH', now(), $3, now(), $4, $5::jsonb, $6
          FROM students s WHERE s.id = $1`;
      const args = (
        n: string,
        notes: string | null,
        snap: string | null,
        cleared: string | null,
      ) => [
        id,
        `B19-${n}-${Math.floor(Math.random() * 1e6)}`,
        user.rows[0]?.id,
        notes,
        snap,
        cleared,
      ];
      await expectSqlError(db, insert, args('a', null, '["x"]', null), CHECK_VIOLATION);
      await expectSqlError(db, insert, args('b', null, '{"a": 1}', '2031-01-01'), CHECK_VIOLATION);
      await expectSqlError(
        db,
        insert,
        args('c', 'pagó el tío', null, '2031-01-01'),
        CHECK_VIOLATION,
      );
      await db.query(insert, args('d', null, '{"studentName": "Ana"}', null));
      await db.query(insert, args('e', null, null, '2031-01-01'));
    });
  });

  it('audit_logs: only the retention redaction may update, only inside a redaction transaction', async () => {
    await inRollback(db, async () => {
      const r = await db.query<{ id: string }>(
        `INSERT INTO audit_logs (id, action, entity, entity_id, before, after)
         VALUES (gen_random_uuid(), 'UPDATE', 'student', 'x', '{"firstName": "Ana"}', '{"firstName": "Eva"}')
         RETURNING id`,
      );
      const id = r.rows[0]?.id;
      const redact = `UPDATE audit_logs SET before = $2::jsonb, after = $2::jsonb WHERE id = $1`;
      await expectSqlError(db, redact, [id, MARKER], INSUFFICIENT_PRIVILEGE);
      await db.query(`SELECT set_config('alq.audit_redaction', 'on', true)`);
      await expectSqlError(db, redact, [id, '{"firstName": "Otra"}'], INSUFFICIENT_PRIVILEGE);
      await expectSqlError(
        db,
        `UPDATE audit_logs SET before = $2::jsonb, after = $2::jsonb, entity = 'user' WHERE id = $1`,
        [id, MARKER],
        INSUFFICIENT_PRIVILEGE,
      );
      await expectSqlError(
        db,
        'UPDATE audit_logs SET before = NULL WHERE id = $1',
        [id],
        INSUFFICIENT_PRIVILEGE,
      );
      await expectSqlError(
        db,
        'DELETE FROM audit_logs WHERE id = $1',
        [id],
        INSUFFICIENT_PRIVILEGE,
      );
      // Free text of the anonymized student: same keys, values replaced by "Anonimizado".
      const scrub = `UPDATE audit_logs SET after = $2::jsonb WHERE id = $1`;
      await expectSqlError(
        db,
        scrub,
        [id, '{"firstName": "Anonimizado", "x": 1}'],
        INSUFFICIENT_PRIVILEGE,
      );
      await expectSqlError(db, scrub, [id, '{}'], INSUFFICIENT_PRIVILEGE);
      await db.query(scrub, [id, '{"firstName": "Anonimizado"}']);
      await db.query(redact, [id, MARKER]);
      const after = await db.query('SELECT before, after FROM audit_logs WHERE id = $1', [id]);
      expect(after.rows[0]).toEqual({
        before: { redacted: 'retention' },
        after: { redacted: 'retention' },
      });
    });
  });

  it('enums: ANONYMIZE and RETENTION_NOTICE', async () => {
    const r = await db.query(
      `SELECT 'ANONYMIZE'::"AuditAction" AS a, 'RETENTION_NOTICE'::"EmailTemplate" AS t`,
    );
    expect(r.rows[0]).toEqual({ a: 'ANONYMIZE', t: 'RETENTION_NOTICE' });
  });
});
