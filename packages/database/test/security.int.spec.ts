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

describe('database security baseline', () => {
  it('enables row level security on EVERY table in schema public', async () => {
    const { rows } = await db.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity ORDER BY 1`,
    );
    expect(rows.map((r) => r.tablename)).toEqual([]);
  });

  it('B39: RLS policies exist only for alq_app (other roles without BYPASSRLS see nothing)', async () => {
    const { rows } = await db.query<{ tablename: string; policyname: string; roles: string[] }>(
      `SELECT tablename, policyname, roles::text[] AS roles FROM pg_policies
       WHERE schemaname = 'public' ORDER BY 1, 2`,
    );
    expect(rows.length).toBeGreaterThan(35);
    const foreign = rows.filter((r) => r.roles.length !== 1 || r.roles[0] !== 'alq_app');
    expect(foreign).toEqual([]);
    const globals = rows
      .filter((r) => r.policyname !== 'alq_tenant')
      .map((r) => `${r.tablename}.${r.policyname}`);
    expect(globals).toEqual(['plan_catalog_state.alq_global']);
    const academies = await db.query<{ cmd: string; qual: string }>(
      `SELECT cmd, qual FROM pg_policies WHERE tablename = 'academies'`,
    );
    expect(academies.rows).toEqual([
      { cmd: 'SELECT', qual: '(id = ( SELECT alq_current_academy() AS alq_current_academy))' },
    ]);
  });

  it('installs pg_trgm and unaccent in schema "extensions", not in public', async () => {
    const { rows } = await db.query<{ extname: string; schema: string }>(
      `SELECT e.extname, n.nspname AS schema FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
       WHERE e.extname IN ('pg_trgm', 'unaccent') ORDER BY 1`,
    );
    expect(rows).toEqual([
      { extname: 'pg_trgm', schema: 'extensions' },
      { extname: 'unaccent', schema: 'extensions' },
    ]);
  });

  it('pins search_path on SECURITY-relevant functions', async () => {
    const { rows } = await db.query<{ proname: string; config: string[] | null }>(
      `SELECT p.proname, p.proconfig AS config FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' ORDER BY 1`,
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.config, r.proname).toContain('search_path=""');
  });

  it('makes audit_logs append-only (UPDATE and DELETE are blocked)', async () => {
    await inRollback(db, async () => {
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO audit_logs (id, action, entity) VALUES (gen_random_uuid(), 'CREATE', 'test') RETURNING id`,
      );
      const id = rows[0]?.id;
      await expectSqlError(db, `UPDATE audit_logs SET entity = 'x' WHERE id = $1`, [id], '42501');
      await expectSqlError(db, `DELETE FROM audit_logs WHERE id = $1`, [id], '42501');
    });
  });
});
