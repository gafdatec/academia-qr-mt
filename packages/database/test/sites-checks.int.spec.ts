import type pg from 'pg';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { expectSqlError, inRollback, pgForTests } from './helpers.js';

const CHECK_VIOLATION = '23514';

let db: pg.Client;
beforeAll(async () => {
  db = pgForTests();
  await db.connect();
});
afterAll(async () => {
  await db.end();
});

describe('B5 sites checks', () => {
  it('rejects bad code', async () => {
    await inRollback(db, async () => {
      await expectSqlError(
        db,
        `INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), $1, 'T', 'Addr', 'D', now())`,
        ['badcode'],
        CHECK_VIOLATION,
      );
    });
  });
  it('pair', async () => {
    await inRollback(db, async () => {
      await expectSqlError(
        db,
        `INSERT INTO sites (id, code, name, address, district, latitude, updated_at) VALUES (gen_random_uuid(), $1, 'T', 'Addr', 'D', 0, now())`,
        ['LIM-01'],
        CHECK_VIOLATION,
      );
    });
  });
  it('range', async () => {
    await inRollback(db, async () => {
      await expectSqlError(
        db,
        `INSERT INTO sites (id, code, name, address, district, latitude, longitude, updated_at) VALUES (gen_random_uuid(), $1, 'T', 'Addr', 'D', 91, 0, now())`,
        ['LIM-01'],
        CHECK_VIOLATION,
      );
    });
  });
  it('settings', async () => {
    await inRollback(db, async () => {
      await expectSqlError(
        db,
        `INSERT INTO sites (id, code, name, address, district, check_in_opens_minutes_before, updated_at) VALUES (gen_random_uuid(), $1, 'T', 'Addr', 'D', 200, now())`,
        ['LIM-01'],
        CHECK_VIOLATION,
      );
    });
  });
});
