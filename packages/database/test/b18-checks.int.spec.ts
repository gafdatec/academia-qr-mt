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

const insert = (doc: string, version: string, notifiedAt = 'NULL', notified = 'NULL') =>
  `INSERT INTO legal_publications (document_id, version, effective_from, families_notified_at, families_notified)
   VALUES ('${doc}', '${version}', '2026-11-22', ${notifiedAt}, ${notified})`;

describe('B18 · legal_publications (raw SQL)', () => {
  it('RLS on, primary key per document and version', async () => {
    const rls = await db.query<{ rowsecurity: boolean }>(
      `SELECT rowsecurity FROM pg_tables WHERE schemaname = 'public' AND tablename = 'legal_publications'`,
    );
    expect(rls.rows[0]?.rowsecurity).toBe(true);
    await inRollback(db, async () => {
      await db.query(insert('terms', '9.1'));
      await expectSqlError(db, insert('terms', '9.1'), [], '23505');
    });
  });

  it('CHECKs: document ids, "major.minor" versions, family notice only for the privacy policy', async () => {
    await inRollback(db, async () => {
      await db.query(insert('privacy', '9.1', 'now()', '0'));
      await db.query(insert('dpa', '9.1'));
      await expectSqlError(db, insert('cookies', '9.2'), [], '23514');
      await expectSqlError(db, insert('terms', 'v9'), [], '23514');
      await expectSqlError(db, insert('terms', '9.3', 'now()', '1'), [], '23514');
      await expectSqlError(db, insert('privacy', '9.4', 'now()'), [], '23514');
      await expectSqlError(db, insert('privacy', '9.5', 'now()', '-1'), [], '23514');
    });
  });

  it('the email enum has LEGAL_PRIVACY_UPDATE', async () => {
    const r = await db.query(`SELECT 'LEGAL_PRIVACY_UPDATE'::"EmailTemplate" AS t`);
    expect(r.rows[0]?.t).toBe('LEGAL_PRIVACY_UPDATE');
  });
});
