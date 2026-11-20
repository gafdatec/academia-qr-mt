import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inRollback, pgForTests } from './helpers.js';

const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';
const EXCLUSION_VIOLATION = '23P01';

let db: pg.Client;
beforeAll(async () => {
  db = pgForTests();
  await db.connect();
});
afterAll(async () => {
  await db.end();
});

/** Expects `run` to fail with the SQLSTATE (inside a savepoint: the transaction stays usable). */
async function fails(run: () => Promise<unknown>, code: string): Promise<void> {
  await db.query('SAVEPOINT b13_expect');
  let actual: string | undefined = 'none';
  try {
    await run();
  } catch (error) {
    actual = (error as { code?: string }).code;
  }
  await db.query('ROLLBACK TO SAVEPOINT b13_expect');
  expect(actual).toBe(code);
}

const one = async (sql: string, params: unknown[] = []): Promise<string> =>
  (await db.query<{ id: string }>(sql, params)).rows[0]?.id ?? '';

async function fixture() {
  const siteId = await one(
    `INSERT INTO sites (id, code, name, address, district, updated_at)
     VALUES (gen_random_uuid(), $1, 'B13', 'Av. B13 123', 'San Borja', now()) RETURNING id`,
    [`ZM-${Math.floor(Math.random() * 900 + 100)}`],
  );
  const groupId = await one(
    `INSERT INTO groups (id, site_id, name, updated_at) VALUES (gen_random_uuid(), $1, 'G13', now()) RETURNING id`,
    [siteId],
  );
  const studentId = await one(
    `INSERT INTO students (id, site_id, first_name, last_name, document_number, birth_date, enrollment_date, updated_at)
     VALUES (gen_random_uuid(), $1, 'B13', 'Alumno', $2, '2015-01-01', '2026-01-05', now()) RETURNING id`,
    [siteId, String(Math.floor(Math.random() * 90_000_000 + 10_000_000))],
  );
  const enrollmentId = await one(
    `INSERT INTO enrollments (id, student_id, group_id, start_date, updated_at)
     VALUES (gen_random_uuid(), $1, $2, '2026-10-01', now()) RETURNING id`,
    [studentId, groupId],
  );
  const charge = (amount: string, due: string, concept = 'OTHER') =>
    one(
      `INSERT INTO charges (id, student_id, site_id, concept, description, amount, due_date, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3::"ChargeConcept", 'B13', $4, $5, now()) RETURNING id`,
      [studentId, siteId, concept, amount, due],
    );
  return { siteId, groupId, studentId, enrollmentId, charge };
}

const part = (chargeId: string, n: number, amount: string, due: string) =>
  db.query(
    `INSERT INTO charge_installments (id, charge_id, number, amount, due_date)
     VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
    [chargeId, n, amount, due],
  );

describe('B13 · payment plans: SQL rule of "what is due"', () => {
  const due = async (chargeId: string, paid: string, cutoff: string) => {
    const { rows } = await db.query<{ next: string | null; overdue: string }>(
      `SELECT to_char(charge_next_due(c.id, c.amount - c.discount, $2::numeric, c.due_date), 'YYYY-MM-DD') AS next,
              charge_overdue_amount(c.id, c.amount - c.discount, $2::numeric, c.due_date, $3::date)::text AS overdue
       FROM charges c WHERE c.id = $1`,
      [chargeId, paid, cutoff],
    );
    return [rows[0]?.next, rows[0]?.overdue];
  };

  it('without a plan: the whole balance is due on the due date', async () => {
    await inRollback(db, async () => {
      const f = await fixture();
      const id = await f.charge('100.00', '2026-11-01');
      expect(await due(id, '0', '2026-11-01')).toEqual(['2026-11-01', '0.00']);
      expect(await due(id, '0', '2026-11-02')).toEqual(['2026-11-01', '100.00']);
      expect(await due(id, '40', '2026-11-02')).toEqual(['2026-11-01', '60.00']);
      expect(await due(id, '100', '2026-11-02')).toEqual([null, '0.00']);
    });
  });

  it('with a plan: payments fill the parts in order, only parts past the cut-off are overdue', async () => {
    {
      // Committed on purpose: the deferred guard only runs at COMMIT.
      const f = await fixture();
      const id = await f.charge('100.00', '2026-11-01');
      await db.query('BEGIN');
      await part(id, 1, '50.00', '2026-11-01');
      await part(id, 2, '30.00', '2026-11-16');
      await part(id, 3, '20.00', '2026-12-01');
      await db.query('COMMIT');
      // Nothing paid: part 1 is overdue the day after its date; the others are not.
      expect(await due(id, '0', '2026-11-02')).toEqual(['2026-11-01', '50.00']);
      // Half paid at enrollment: nothing is owed until part 2 passes.
      expect(await due(id, '50', '2026-11-16')).toEqual(['2026-11-16', '0.00']);
      expect(await due(id, '50', '2026-11-17')).toEqual(['2026-11-16', '30.00']);
      // A partial payment of part 2 leaves the rest of that part overdue.
      expect(await due(id, '60', '2026-11-17')).toEqual(['2026-11-16', '20.00']);
      expect(await due(id, '80', '2026-11-17')).toEqual(['2026-12-01', '0.00']);
      expect(await due(id, '80', '2026-12-02')).toEqual(['2026-12-01', '20.00']);
      expect(await due(id, '100', '2026-12-31')).toEqual([null, '0.00']);
      await db.query('DELETE FROM charge_installments WHERE charge_id = $1', [id]);
    }
  });

  it('a plan is checked at commit: 2-6 parts, numbered 1..n, ascending, adding up to the net', async () => {
    const f = await fixture();
    const id = await f.charge('100.00', '2026-11-01');
    const attempt = async (parts: Array<[number, string, string]>) => {
      await db.query('BEGIN');
      for (const [n, amount, date] of parts) await part(id, n, amount, date);
      try {
        await db.query('COMMIT');
        return 'ok';
      } catch (error) {
        await db.query('ROLLBACK');
        return (error as { code?: string }).code;
      }
    };
    expect(await attempt([[1, '100.00', '2026-11-01']])).toBe(CHECK_VIOLATION);
    expect(
      await attempt([
        [1, '50.00', '2026-11-01'],
        [2, '40.00', '2026-11-16'],
      ]),
    ).toBe(CHECK_VIOLATION);
    expect(
      await attempt([
        [1, '50.00', '2026-11-16'],
        [2, '50.00', '2026-11-01'],
      ]),
    ).toBe(CHECK_VIOLATION);
    expect(
      await attempt([
        [1, '50.00', '2026-11-01'],
        [3, '50.00', '2026-11-16'],
      ]),
    ).toBe(CHECK_VIOLATION);
    expect(
      await attempt([
        [1, '50.00', '2026-11-01'],
        [2, '50.00', '2026-11-16'],
      ]),
    ).toBe('ok');
    await db.query('BEGIN');
    await fails(() => part(id, 7, '1.00', '2026-12-20'), CHECK_VIOLATION);
    await db.query('ROLLBACK');
    await db.query('DELETE FROM charge_installments WHERE charge_id = $1', [id]);
  });
});

describe('B13 · uniforms, leaves and ended enrollments', () => {
  it('one live delivery per charge; a revocation needs its reason', async () => {
    await inRollback(db, async () => {
      const f = await fixture();
      const chargeId = await f.charge('80.00', '2026-11-01', 'UNIFORM');
      const deliver = (extra = '') =>
        db.query(
          `INSERT INTO uniform_deliveries (id, student_id, site_id, charge_id, delivered_on, items, updated_at${extra ? ', revoked_at' : ''})
           VALUES (gen_random_uuid(), $1, $2, $3, '2026-11-05', 'Camiseta y short', now()${extra})`,
          [f.studentId, f.siteId, chargeId],
        );
      await deliver();
      await fails(() => deliver(), UNIQUE_VIOLATION);
      await fails(() => deliver(', now()'), CHECK_VIOLATION);
      await db.query(
        `UPDATE uniform_deliveries SET revoked_at = now(), revoke_reason = 'Error' WHERE charge_id = $1`,
        [chargeId],
      );
      await deliver(); // after the revocation the charge can be delivered again
    });
  });

  it('leaves: valid range, a reason, and no overlap between live leaves of an enrollment', async () => {
    await inRollback(db, async () => {
      const f = await fixture();
      const leave = (from: string, to: string, reason = 'Lesión') =>
        db.query(
          `INSERT INTO enrollment_leaves (id, enrollment_id, student_id, site_id, start_date, end_date, reason, updated_at)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, now()) RETURNING id`,
          [f.enrollmentId, f.studentId, f.siteId, from, to, reason],
        );
      await leave('2026-11-10', '2026-11-16');
      await fails(() => leave('2026-11-16', '2026-11-20'), EXCLUSION_VIOLATION);
      await fails(() => leave('2026-12-10', '2026-12-09'), CHECK_VIOLATION);
      await fails(() => leave('2026-12-01', '2027-03-15'), CHECK_VIOLATION);
      await fails(() => leave('2026-12-01', '2026-12-02', ' '), CHECK_VIOLATION);
      // A cancelled leave no longer blocks its dates.
      await db.query(
        `UPDATE enrollment_leaves SET cancelled_at = now(), cancel_reason = 'Error' WHERE enrollment_id = $1`,
        [f.enrollmentId],
      );
      await leave('2026-11-16', '2026-11-20');
    });
  });

  it('ENDED ⇔ ended_at: raw updates get the current instant, the instant never stays alone', async () => {
    await inRollback(db, async () => {
      const f = await fixture();
      await db.query(
        `UPDATE enrollments SET status = 'ENDED', end_date = '2026-11-10' WHERE id = $1`,
        [f.enrollmentId],
      );
      const { rows } = await db.query<{ ended: boolean }>(
        'SELECT ended_at IS NOT NULL AS ended FROM enrollments WHERE id = $1',
        [f.enrollmentId],
      );
      expect(rows[0]?.ended).toBe(true);
      const other = await fixture();
      await fails(
        () =>
          db.query('UPDATE enrollments SET ended_at = now() WHERE id = $1', [other.enrollmentId]),
        CHECK_VIOLATION,
      );
    });
  });
});
