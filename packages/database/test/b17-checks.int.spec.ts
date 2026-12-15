import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectSqlError, inRollback, pgForTests } from './helpers.js';

let db: pg.Client;
beforeAll(async () => {
  db = pgForTests();
  await db.connect();
});
afterAll(async () => {
  await db.end();
});

const TABLES = [
  'subscription_licenses',
  'subscription_state',
  'academy_profile',
  'legal_acceptances',
];

async function anyUser(): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO users (id, username, password_hash, role, first_name, last_name, updated_at)
     VALUES (gen_random_uuid(), 'b17-' || substr(md5(random()::text), 1, 10), 'x', 'SYSTEM_ADMIN', 'B', 'D', now())
     RETURNING id`,
  );
  return rows[0]?.id ?? '';
}

const license = (o: Record<string, string> = {}) => {
  const v = {
    grace: '7',
    limit: '80',
    starts: '2026-11-22',
    paid: '2026-12-22',
    instance: 'academia-demo',
    doc: '20612538086',
    ...o,
  };
  return `INSERT INTO subscription_licenses (id, license_id, instance_id, academy_name, plan, student_limit,
            period, starts_at, paid_until, grace_days, issued_at, customer_document_type,
            customer_document_number, token)
          VALUES (gen_random_uuid(), gen_random_uuid(), '${v.instance}', 'Demo', 'BASIC', ${v.limit},
            'MONTHLY', '${v.starts}', '${v.paid}', ${v.grace}, now(), 'RUC', '${v.doc}', 'ALQL1.x.y')`;
};

const profile = (cols: Record<string, string | null>) => {
  const base: Record<string, string | null> = {
    customer_type: 'COMPANY',
    legal_name: 'Academia SAC',
    document_type: 'RUC',
    document_number: '20612538086',
    address: 'Av. Ejemplo 123',
    representative_name: 'Ana Pérez',
    representative_document_type: 'DNI',
    representative_document_number: '12345678',
    email: 'a@b.pe',
    phone: '999888777',
    ...cols,
  };
  const keys = Object.keys(base);
  const vals = keys.map((k) => (base[k] === null ? 'NULL' : `'${base[k]}'`));
  // B38: academy_id defaults to the only academy of the test database.
  return `INSERT INTO academy_profile (${keys.join(', ')}, updated_at) VALUES (${vals.join(', ')}, now())`;
};

describe('B17 · subscription tables (raw SQL)', () => {
  it('RLS on the four tables; trial row created by the migration (one per academy, B38)', async () => {
    const rls = await db.query<{ tablename: string; rowsecurity: boolean }>(
      `SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' AND tablename = ANY($1) ORDER BY 1`,
      [TABLES],
    );
    expect(rls.rows).toEqual(TABLES.sort().map((t) => ({ tablename: t, rowsecurity: true })));
    const state = await db.query(
      `SELECT s.academy_id = a.id AS mine FROM subscription_state s, academies a`,
    );
    expect(state.rows).toEqual([{ mine: true }]);
    await inRollback(db, async () => {
      await expectSqlError(db, `INSERT INTO subscription_state DEFAULT VALUES`, [], '23505');
      await expectSqlError(
        db,
        `INSERT INTO subscription_state (academy_id) VALUES (gen_random_uuid())`,
        [],
        '23503',
      );
    });
  });

  it('license CHECKs: grace 0–30, limit > 0 or null, dates in order, formats', async () => {
    await inRollback(db, async () => {
      await db.query(license());
      await db.query(license({ limit: 'NULL', grace: '0' }));
      await expectSqlError(db, license({ grace: '31' }), [], '23514');
      await expectSqlError(db, license({ limit: '0' }), [], '23514');
      await expectSqlError(db, license({ paid: '2026-11-01' }), [], '23514');
      await expectSqlError(db, license({ instance: 'Bad Instance' }), [], '23514');
      await expectSqlError(db, license({ doc: '20-61' }), [], '23514');
    });
  });

  it('academy profile: one per academy and document/representative rules by customer type', async () => {
    await inRollback(db, async () => {
      await db.query(profile({}));
      await expectSqlError(db, profile({}), [], '23505');
    });
    const person = {
      customer_type: 'PERSON',
      document_type: 'DNI',
      document_number: '12345678',
      representative_name: null,
      representative_document_type: null,
      representative_document_number: null,
    };
    await inRollback(db, async () => {
      await db.query(profile(person));
    });
    await inRollback(db, async () => {
      await expectSqlError(db, profile({ ...person, representative_name: 'X' }), [], '23514');
      await expectSqlError(db, profile({ ...person, document_type: 'RUC' }), [], '23514');
      await expectSqlError(db, profile({ document_number: '10612538081' }), [], '23514');
      await expectSqlError(db, profile({ representative_name: null }), [], '23514');
      await expectSqlError(
        db,
        profile({
          ...person,
          customer_type: 'PERSON_WITH_RUC',
          document_type: 'RUC',
          document_number: '20612538086',
        }),
        [],
        '23514',
      );
    });
  });

  it('legal_acceptances: append-only (UPDATE/DELETE blocked) and format CHECKs', async () => {
    await inRollback(db, async () => {
      const user = await anyUser();
      const sql = (doc: string, sha: string) =>
        `INSERT INTO legal_acceptances (id, document_id, version, content_sha256, content, profile_snapshot, user_id)
         VALUES (gen_random_uuid(), '${doc}', '1.0', '${sha}', '# Texto', '{"legalName":"A"}', '${user}') RETURNING id`;
      const { rows } = await db.query<{ id: string }>(sql('terms', 'ab'.repeat(32)));
      const id = rows[0]?.id;
      await expectSqlError(
        db,
        `UPDATE legal_acceptances SET content = 'x' WHERE id = $1`,
        [id],
        '42501',
      );
      await expectSqlError(db, `DELETE FROM legal_acceptances WHERE id = $1`, [id], '42501');
      await expectSqlError(db, sql('cookies', 'ab'.repeat(32)), [], '23514');
      await expectSqlError(db, sql('dpa', 'AB'.repeat(32)), [], '23514');
    });
  });

  it('the email enum has LEGAL_ACCEPTANCE', async () => {
    const r = await db.query(`SELECT 'LEGAL_ACCEPTANCE'::"EmailTemplate" AS t`);
    expect(r.rows[0]?.t).toBe('LEGAL_ACCEPTANCE');
  });
});
