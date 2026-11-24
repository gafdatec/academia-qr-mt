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

/** A throwaway user inside the rolled-back transaction (the rows need a valid foreign key). */
const newUser = async (): Promise<string> => {
  const r = await db.query<{ id: string }>(
    `INSERT INTO users (id, username, password_hash, role, first_name, last_name, updated_at)
     VALUES (gen_random_uuid(), 'b23-' || gen_random_uuid() || '@test.local', 'x', 'GUARDIAN',
             'B23', 'Prueba', now())
     RETURNING id`,
  );
  const id = r.rows[0]?.id;
  if (!id) throw new Error('b23: could not create the test user');
  return id;
};

const insert = (user: string, key: string, version = 1, step = 0, status = 'COMPLETED') =>
  `INSERT INTO user_onboarding (user_id, tour_key, version, status, step, updated_at)
   VALUES ('${user}', '${key}', ${version}, '${status}', ${step}, now())`;

describe('B23 · user_onboarding (raw SQL)', () => {
  it('RLS on, one row per user and guide', async () => {
    const rls = await db.query<{ rowsecurity: boolean }>(
      `SELECT rowsecurity FROM pg_tables WHERE schemaname = 'public' AND tablename = 'user_onboarding'`,
    );
    expect(rls.rows[0]?.rowsecurity).toBe(true);
    await inRollback(db, async () => {
      const user = await newUser();
      await db.query(insert(user, 'admin.students'));
      await expectSqlError(db, insert(user, 'admin.students'), [], '23505');
    });
  });

  it('CHECKs: catalog-like keys, versions from 1, steps 0–30, known statuses', async () => {
    await inRollback(db, async () => {
      const user = await newUser();
      await db.query(insert(user, 'welcome'));
      await db.query(insert(user, 'portal.qr', 2, 30, 'DISMISSED'));
      await db.query(insert(user, 'admin.fee-plans', 1, 0, 'PENDING'));
      await expectSqlError(db, insert(user, 'Admin.Students'), [], '23514');
      await expectSqlError(db, insert(user, 'admin.students; drop'), [], '23514');
      await expectSqlError(db, insert(user, 'admin.users', 0), [], '23514');
      await expectSqlError(db, insert(user, 'admin.sites', 1, 31), [], '23514');
      await expectSqlError(db, insert(user, 'admin.sites', 1, -1), [], '23514');
      await expectSqlError(db, insert(user, 'admin.groups', 1, 0, 'SKIPPED'), [], '22P02');
      await expectSqlError(
        db,
        insert('00000000-0000-7000-8000-000000000000', 'welcome'),
        [],
        '23503',
      );
    });
  });
});
