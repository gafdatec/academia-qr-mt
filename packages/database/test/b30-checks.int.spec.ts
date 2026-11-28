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

const TOKEN = `ACAT1.${'a'.repeat(40)}.${'b'.repeat(86)}`;
const accept = `UPDATE plan_catalog_state
  SET catalog_version = $1, token = $2, accepted_at = now(), checked_at = now(), last_result = 'ACCEPTED'
  WHERE id = 1`;

describe('B30 · plan_catalog_state (singleton, CHECKs, RLS)', () => {
  it('exists once, empty, with row level security', async () => {
    const { rows } = await db.query(
      'SELECT id, catalog_version, token, accepted_at FROM plan_catalog_state',
    );
    expect(rows).toEqual([{ id: 1, catalog_version: null, token: null, accepted_at: null }]);
    const rls = await db.query<{ relrowsecurity: boolean }>(
      `SELECT relrowsecurity FROM pg_class WHERE relname = 'plan_catalog_state'`,
    );
    expect(rls.rows[0]?.relrowsecurity).toBe(true);
    await inRollback(db, async () => {
      await expectSqlError(db, 'INSERT INTO plan_catalog_state (id) VALUES (2)', [], '23514');
      await expectSqlError(db, 'INSERT INTO plan_catalog_state (id) VALUES (1)', [], '23505');
    });
  });

  it('version, token and acceptance go together; only ACAT1 tokens and known results', async () => {
    await inRollback(db, async () => {
      await db.query(accept, [3, TOKEN]);
      await expectSqlError(db, accept, [0, TOKEN], '23514');
      await expectSqlError(db, accept, [3, 'ALQL1.x.y'], '23514');
      await expectSqlError(db, 'UPDATE plan_catalog_state SET token = NULL', [], '23514');
      await expectSqlError(db, `UPDATE plan_catalog_state SET last_result = 'OK'`, [], '23514');
    });
    await inRollback(db, async () => {
      await db.query(
        `UPDATE plan_catalog_state SET checked_at = now(), last_result = 'UNAVAILABLE'`,
      );
    });
  });
});
