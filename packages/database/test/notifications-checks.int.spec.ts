import type pg from 'pg';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { expectSqlError, inRollback, pgForTests } from './helpers.js';

const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';

let db: pg.Client;
beforeAll(async () => {
  db = pgForTests();
  await db.connect();
});
afterAll(async () => {
  await db.end();
});

const outbox = `INSERT INTO email_outbox (id, template, to_email, subject, payload, idempotency_key,
  status, attempts, sent_at, updated_at)
  VALUES (gen_random_uuid(), 'ATTENDANCE_CONFIRMATION', 'a@b.pe', 's', '{}', $1, $2, $3, $4, now())`;

describe('B11 notifications and outbox constraints', () => {
  it('notifications.dedupe_key is unique (scheduled reminders are idempotent)', async () => {
    await inRollback(db, async () => {
      const user = await db.query<{ id: string }>(
        `INSERT INTO users (id, username, password_hash, role, first_name, last_name, updated_at)
         VALUES (gen_random_uuid(), $1, 'x', 'SITE_ADMIN', 'B11', 'Admin', now()) RETURNING id`,
        [`b11-${Math.random()}@test.local`],
      );
      const insert = `INSERT INTO notifications (id, user_id, type, title, body, dedupe_key)
        VALUES (gen_random_uuid(), $1, 'PAYMENT_OVERDUE', 't', 'b', $2)`;
      const userId = user.rows[0]?.id;
      await db.query(insert, [userId, 'overdue:x:w0']);
      await db.query(insert, [userId, null]);
      await db.query(insert, [userId, null]);
      await expectSqlError(db, insert, [userId, 'overdue:x:w0'], UNIQUE_VIOLATION);
    });
  });

  it('PROCESSING needs a counted attempt; SENT needs sent_at', async () => {
    await inRollback(db, async () => {
      await db.query(outbox, ['b11:ok-processing', 'PROCESSING', 1, null]);
      await db.query(outbox, ['b11:ok-sent', 'SENT', 1, new Date()]);
      await expectSqlError(
        db,
        outbox,
        ['b11:bad-processing', 'PROCESSING', 0, null],
        CHECK_VIOLATION,
      );
      await expectSqlError(db, outbox, ['b11:bad-sent', 'SENT', 1, null], CHECK_VIOLATION);
    });
  });
});
