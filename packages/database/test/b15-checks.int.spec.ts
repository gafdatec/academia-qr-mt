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

const insert = (sha: string, summary = '{"counts":{}}') =>
  `INSERT INTO import_batches (id, file_name, sha256, summary)
   VALUES (gen_random_uuid(), 'carga.xlsx', '${sha}', '${summary}'::jsonb)`;

describe('B15 · import_batches (raw SQL)', () => {
  it('sha256 is 64 lowercase hex digits, unique; summary is a JSON object; RLS on', async () => {
    await inRollback(db, async () => {
      const sha = 'ab'.repeat(32);
      await db.query(insert(sha));
      await expectSqlError(db, insert(sha), [], '23505');
      await expectSqlError(db, insert('AB'.repeat(32)), [], '23514');
      await expectSqlError(db, insert('abc'), [], '23514');
      await expectSqlError(db, insert('cd'.repeat(32), '[1,2]'), [], '23514');
    });
    const rls = await db.query<{ rowsecurity: boolean }>(
      `SELECT rowsecurity FROM pg_tables WHERE schemaname = 'public' AND tablename = 'import_batches'`,
    );
    expect(rls.rows[0]?.rowsecurity).toBe(true);
  });

  it('the audit enum has the IMPORT action', async () => {
    const r = await db.query(`SELECT 'IMPORT'::"AuditAction" AS a`);
    expect(r.rows[0]?.a).toBe('IMPORT');
  });
});
