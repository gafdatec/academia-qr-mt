import { verify } from '@node-rs/argon2';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertSeedOptions, limaToday, runSeed, seedOptionsFromEnv } from '../prisma/seed/run.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { FIXED_NOW, pgForTests, prismaForTests, TEST_SEED } from './helpers.js';

let prisma: PrismaClient;
let db: pg.Client;
const TABLES = [
  'users',
  'sites',
  'students',
  'guardians',
  'charges',
  'payments',
  'payment_allocations',
  'attendances',
];

async function counts(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of TABLES) {
    const { rows } = await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${t}`);
    out[t] = Number(rows[0]?.n);
  }
  return out;
}

beforeAll(async () => {
  prisma = prismaForTests();
  db = pgForTests();
  await db.connect();
  const first = await runSeed(prisma, TEST_SEED);
  expect(first).toEqual({ adminCreated: true, demoCreated: true, today: '2026-11-06' });
}, 120_000);

afterAll(async () => {
  await prisma.$disconnect();
  await db.end();
});

describe('seed options', () => {
  it('refuses demo data in production', () => {
    expect(() => assertSeedOptions({ ...TEST_SEED, production: true })).toThrow(
      /not allowed when NODE_ENV=production/,
    );
    const env = {
      NODE_ENV: 'production',
      SEED_ADMIN_EMAIL: 'a@b.co',
      SEED_ADMIN_PASSWORD: 'x'.repeat(12),
    };
    expect(seedOptionsFromEnv(env).demo).toBe(false);
    expect(seedOptionsFromEnv({ ...env, SEED_DEMO: 'true' }).demo).toBe(true); // ...and then assert rejects it
  });

  it('requires an admin email and strong-enough passwords', () => {
    expect(() => assertSeedOptions({ ...TEST_SEED, adminEmail: '' })).toThrow(/SEED_ADMIN_EMAIL/);
    expect(() => assertSeedOptions({ ...TEST_SEED, adminPassword: 'short' })).toThrow(
      /SEED_ADMIN_PASSWORD/,
    );
    expect(() => assertSeedOptions({ ...TEST_SEED, demoPassword: undefined })).toThrow(
      /SEED_DEMO_PASSWORD/,
    );
  });

  it('computes business dates in America/Lima', () => {
    expect(limaToday(new Date('2026-11-07T04:59:00.000Z'))).toBe('2026-11-06');
    expect(limaToday(new Date('2026-11-07T05:00:00.000Z'))).toBe('2026-11-07');
  });
});

describe('seed result', () => {
  it('is idempotent (second run changes nothing and keeps the admin password)', async () => {
    const before = await counts();
    const second = await runSeed(prisma, { ...TEST_SEED, adminPassword: 'another-password-456' });
    expect(second).toEqual({
      adminCreated: false,
      demoCreated: false,
      today: limaToday(FIXED_NOW),
    });
    expect(await counts()).toEqual(before);
    const admin = await prisma.user.findUniqueOrThrow({
      where: { username: 'root.admin@example.com' },
    });
    expect(await verify(admin.passwordHash, TEST_SEED.adminPassword)).toBe(true);
    expect(admin.passwordHash.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true);
    expect(admin).toMatchObject({
      role: 'SYSTEM_ADMIN',
      email: 'root.admin@example.com',
      mustChangePassword: true,
    });
  });

  it('creates every role and assigns site admins to their site only', async () => {
    const { rows } = await db.query<{ role: string; n: string }>(
      `SELECT role, count(*) AS n FROM users GROUP BY role ORDER BY role`,
    );
    expect(Object.fromEntries(rows.map((r) => [r.role, Number(r.n)]))).toEqual({
      GENERAL_ADMIN: 1,
      GUARDIAN: 1,
      SITE_ADMIN: 2,
      STUDENT: 1,
      SYSTEM_ADMIN: 1,
    });
    const assignments = await db.query<{ username: string; code: string }>(
      `SELECT u.username, s.code FROM user_sites us JOIN users u ON u.id = us.user_id JOIN sites s ON s.id = us.site_id ORDER BY 2`,
    );
    expect(assignments.rows).toEqual([
      { username: 'admin.sanborja@example.com', code: 'LIM-01' },
      { username: 'admin.miraflores@example.com', code: 'LIM-02' },
    ]);
  });

  it('links a guardian to children in different sites', async () => {
    const { rows } = await db.query<{ code: string }>(
      `SELECT DISTINCT s.code FROM guardians g
       JOIN student_guardians sg ON sg.guardian_id = g.id JOIN students st ON st.id = sg.student_id JOIN sites s ON s.id = st.site_id
       WHERE g.document_number = '40000001' ORDER BY 1`,
    );
    expect(rows.map((r) => r.code)).toEqual(['LIM-01', 'LIM-02']);
  });

  it('keeps money consistent: charge.amount_paid = sum(allocations) and payment.amount = sum(allocations)', async () => {
    const charges = await db.query(
      `SELECT c.id FROM charges c LEFT JOIN payment_allocations a ON a.charge_id = c.id
       GROUP BY c.id HAVING c.amount_paid <> COALESCE(sum(a.amount), 0)`,
    );
    expect(charges.rows).toEqual([]);
    const payments = await db.query(
      `SELECT p.id FROM payments p JOIN payment_allocations a ON a.payment_id = p.id GROUP BY p.id HAVING p.amount <> sum(a.amount)`,
    );
    expect(payments.rows).toEqual([]);
    const status = await db.query(
      `SELECT id FROM charges WHERE (status = 'PAID') <> (amount_paid = amount - discount)`,
    );
    expect(status.rows).toEqual([]);
  });

  it('numbers receipts per site without gaps and stores the counter in sequences', async () => {
    const { rows } = await db.query<{ code: string; n: string; max: string; value: number }>(
      `SELECT s.code, count(p.id) AS n, max(p.receipt_number) AS max, q.value
       FROM sites s JOIN payments p ON p.site_id = s.id JOIN sequences q ON q.site_id = s.id AND q.name = 'receipt'
       GROUP BY s.code, q.value ORDER BY 1`,
    );
    expect(rows.length).toBe(2);
    for (const r of rows) {
      expect(Number(r.n)).toBe(r.value);
      expect(r.max).toBe(`${r.code}-${String(r.value).padStart(6, '0')}`);
    }
  });

  it('covers the payment scenarios used by the UI: paid, due soon, overdue, partially paid', async () => {
    const { rows } = await db.query<{ dni: string; status: string; due: string }>(
      `SELECT DISTINCT ON (st.document_number) st.document_number AS dni, c.status, to_char(c.due_date, 'YYYY-MM-DD') AS due
       FROM charges c JOIN students st ON st.id = c.student_id
       WHERE c.concept = 'MONTHLY_FEE' ORDER BY st.document_number, c.period_start DESC`,
    );
    expect(rows).toEqual([
      // B10 rule: monthly periods anchored to the start day, due on their first day, issued
      // up to 7 days ahead (today = 2026-11-06).
      { dni: '70000001', status: 'PAID', due: '2026-10-18' },
      { dni: '70000002', status: 'PENDING', due: '2026-11-09' },
      { dni: '70000003', status: 'PENDING', due: '2026-10-21' },
      { dni: '70000004', status: 'PARTIALLY_PAID', due: '2026-10-28' },
      { dni: '70000005', status: 'PAID', due: '2026-10-17' },
    ]);
  });

  it('flags attendances recorded while the student had overdue debt (alert only, never blocks)', async () => {
    const { rows } = await db.query<{ dni: string; flagged: string; total: string }>(
      `SELECT st.document_number AS dni, count(*) FILTER (WHERE a.had_overdue_debt) AS flagged, count(*) AS total
       FROM attendances a JOIN students st ON st.id = a.student_id GROUP BY 1 ORDER BY 1`,
    );
    const byDni = Object.fromEntries(
      rows.map((r) => [r.dni, { flagged: Number(r.flagged), total: Number(r.total) }]),
    );
    expect(Object.keys(byDni).length).toBe(5);
    expect(byDni['70000001']?.flagged).toBe(0);
    expect(byDni['70000003']?.flagged).toBeGreaterThan(0);
    expect(byDni['70000003']?.total).toBeGreaterThan(byDni['70000003']?.flagged ?? 0);
  });

  it('finds people with accent/ñ-insensitive, typo-tolerant search (pg_trgm + unaccent)', async () => {
    const search = async (term: string, table: 'students' | 'guardians') => {
      const { rows } = await db.query<{ first_name: string }>(
        `SELECT first_name FROM ${table}
         WHERE public.f_unaccent(lower(first_name || ' ' || last_name)) OPERATOR(extensions.%) public.f_unaccent(lower($1))
         ORDER BY extensions.similarity(public.f_unaccent(lower(first_name || ' ' || last_name)), public.f_unaccent(lower($1))) DESC`,
        [term],
      );
      return rows.map((r) => r.first_name);
    };
    expect(await search('sofia nahui', 'students')).toEqual(['Sofía']);
    expect(await search('jorge ñahui cordova', 'guardians')).toContain('Jorge');
    expect((await search('diego ramos pared', 'students'))[0]).toBe('Diego');
    const partialDni = await db.query(
      `SELECT 1 FROM guardians WHERE document_number LIKE '%0003%'`,
    );
    expect(partialDni.rowCount).toBe(1);
  });
});
