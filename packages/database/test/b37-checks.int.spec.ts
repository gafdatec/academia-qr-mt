import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectSqlError, inRollback, pgForTests } from './helpers.js';

const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';
const APPEND_ONLY = '42501';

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

async function student(siteId: string) {
  return one(
    `INSERT INTO students (id, site_id, first_name, last_name, document_number, birth_date, enrollment_date, updated_at)
     VALUES (gen_random_uuid(), $1, 'B37', 'Alumno', $2, '2015-01-01', '2026-01-05', now()) RETURNING id`,
    [siteId, String(Math.floor(Math.random() * 90_000_000 + 10_000_000))],
  );
}

async function fixture() {
  const site = (prefix: string) =>
    one(
      `INSERT INTO sites (id, code, name, address, district, updated_at)
       VALUES (gen_random_uuid(), $1, 'B37', 'Av. B37 123', 'Surco', now()) RETURNING id`,
      [`${prefix}-${Math.floor(Math.random() * 900 + 100)}`],
    );
  const siteId = await site('WA');
  const otherSiteId = await site('WB');
  const studentId = await student(siteId);
  const otherStudentId = await student(siteId);
  const chargeId = await one(
    `INSERT INTO charges (id, student_id, site_id, concept, description, amount, due_date, updated_at)
     VALUES (gen_random_uuid(), $1, $2, 'OTHER', 'B37', 80, '2026-11-01', now()) RETURNING id`,
    [studentId, siteId],
  );
  return { siteId, otherSiteId, studentId, otherStudentId, chargeId };
}

const INSERT = `INSERT INTO charge_reminders (id, charge_id, student_id, site_id, client_ref)
  VALUES (gen_random_uuid(), $1, $2, $3, $4) RETURNING id`;
const REF = '019b2c1e-0000-7000-8000-000000000001';

describe('B37 · whatsapp_settings (singleton, CHECKs, RLS)', () => {
  it('exists once with the default template (null) and row level security', async () => {
    const { rows } = await db.query(
      'SELECT id, template, payment_methods, updated_at FROM whatsapp_settings',
    );
    expect(rows).toEqual([{ id: 1, template: null, payment_methods: '', updated_at: null }]);
    const rls = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `SELECT relname, relrowsecurity FROM pg_class
       WHERE relname IN ('whatsapp_settings', 'charge_reminders') ORDER BY relname`,
    );
    expect(rls.rows.map((r) => [r.relname, r.relrowsecurity])).toEqual([
      ['charge_reminders', true],
      ['whatsapp_settings', true],
    ]);
    await inRollback(db, async () => {
      await expectSqlError(
        db,
        'INSERT INTO whatsapp_settings (id) VALUES (2)',
        [],
        CHECK_VIOLATION,
      );
      await expectSqlError(
        db,
        'INSERT INTO whatsapp_settings (id) VALUES (1)',
        [],
        UNIQUE_VIOLATION,
      );
    });
  });

  it('a saved template has its date and a sane length', async () => {
    await inRollback(db, async () => {
      await db.query(
        `UPDATE whatsapp_settings SET template = $1, updated_at = now() WHERE id = 1`,
        ['Hola {apoderado}, debe {monto}.'],
      );
      await expectSqlError(
        db,
        'UPDATE whatsapp_settings SET updated_at = NULL',
        [],
        CHECK_VIOLATION,
      );
      await expectSqlError(
        db,
        `UPDATE whatsapp_settings SET template = 'corto'`,
        [],
        CHECK_VIOLATION,
      );
    });
  });
});

describe('B37 · charge_reminders (same student and site, once per clientRef, append-only)', () => {
  it('counts a charge once per clientRef and only for its own student and site', async () => {
    await inRollback(db, async () => {
      const f = await fixture();
      const id = await one(INSERT, [f.chargeId, f.studentId, f.siteId, REF]);
      expect(id).not.toBe('');
      await expectSqlError(db, INSERT, [f.chargeId, f.studentId, f.siteId, REF], UNIQUE_VIOLATION);
      await expectSqlError(
        db,
        INSERT,
        [f.chargeId, f.otherStudentId, f.siteId, REF.replace(/1$/, '2')],
        CHECK_VIOLATION,
      );
      await expectSqlError(
        db,
        INSERT,
        [f.chargeId, f.studentId, f.otherSiteId, REF.replace(/1$/, '3')],
        CHECK_VIOLATION,
      );
      const { rows } = await db.query<{ channel: string }>(
        'SELECT channel FROM charge_reminders WHERE id = $1',
        [id],
      );
      expect(rows[0]?.channel).toBe('WHATSAPP');
    });
  });

  it('is never updated or deleted by the app', async () => {
    await inRollback(db, async () => {
      const f = await fixture();
      const id = await one(INSERT, [f.chargeId, f.studentId, f.siteId, REF]);
      await expectSqlError(
        db,
        'UPDATE charge_reminders SET created_at = now() WHERE id = $1',
        [id],
        APPEND_ONLY,
      );
      await expectSqlError(db, 'DELETE FROM charge_reminders WHERE id = $1', [id], APPEND_ONLY);
    });
  });
});
