// B34 · demo:reset on a real PostgreSQL (the TEST database plays both roles: the snapshot is
// read first, then the same database is rebuilt as the demo).
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type ResetSummary, resetDemoDatabase } from '../prisma/demo/reset.js';
import { DEMO_CONTACT, readSnapshot } from '../prisma/demo/snapshot.js';
import { runSeed } from '../prisma/seed/run.js';
import { buildShowcasePlan } from '../prisma/seed/showcase/index.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import rebuildTestDatabase from './global-setup.js';
import { FIXED_NOW, pgForTests, prismaForTests, TEST_SEED } from './helpers.js';

let prisma: PrismaClient;
let db: pg.Client;
let adminId: string;
let adminHash: string;
let summary: ResetSummary;
const TODAY = '2026-11-06';

async function scalar(sql: string): Promise<number> {
  const { rows } = await db.query<{ n: string }>(sql);
  return Number(rows[0]?.n);
}

async function acceptance(userId: string, documentId: string, version: string, at: string) {
  await prisma.legalAcceptance.create({
    data: {
      documentId,
      version,
      contentSha256: 'a'.repeat(64),
      content: `texto ${documentId} ${version}`,
      profileSnapshot: {
        legalName: 'Academia E2E S.A.C.',
        representativeName: 'Ana Pérez Soto',
        representativeDocumentNumber: '12345678',
        email: 'contacto@academia-e2e.pe',
      },
      userId,
      acceptedAt: new Date(at),
    },
  });
}

beforeAll(async () => {
  prisma = prismaForTests();
  db = pgForTests();
  await db.connect();
  await db.query(
    'TRUNCATE TABLE users, sites, academy_profile, subscription_licenses, legal_acceptances, legal_publications, audit_logs RESTART IDENTITY CASCADE',
  );
  await runSeed(prisma, TEST_SEED);
  await prisma.user.update({
    where: { username: 'root.admin@example.com' },
    data: { phone: '+51987654321' },
  });
  const admin = await prisma.user.findUniqueOrThrow({
    where: { username: 'root.admin@example.com' },
  });
  adminId = admin.id;
  adminHash = admin.passwordHash;
  const tester = await prisma.user.findUniqueOrThrow({
    where: { username: 'general@example.com' },
  });
  await prisma.academyProfile.create({
    data: {
      customerType: 'COMPANY',
      legalName: 'Academia E2E S.A.C.',
      documentType: 'RUC',
      documentNumber: '20612538086',
      address: 'Av. Prueba 123',
      representativeName: 'Ana Pérez Soto',
      representativeDocumentType: 'DNI',
      representativeDocumentNumber: '12345678',
      email: 'contacto@academia-e2e.pe',
      phone: '+51999888777',
      updatedById: tester.id,
    },
  });
  await prisma.subscriptionLicense.create({
    data: {
      licenseId: '019a0000-0000-7000-8000-000000000001',
      instanceId: 'local-dev',
      academyName: 'Academia E2E',
      plan: 'STANDARD',
      studentLimit: 250,
      period: 'MONTHLY',
      startsAt: new Date('2026-11-01'),
      paidUntil: new Date('2026-12-27'),
      graceDays: 7,
      issuedAt: new Date('2026-11-01T10:00:00Z'),
      customerDocumentType: 'RUC',
      customerDocumentNumber: '20612538086',
      token: 'ALQL1.fake',
      activatedById: tester.id,
    },
  });
  await acceptance(adminId, 'terms', '1.0', '2026-11-01T10:00:00Z');
  await acceptance(adminId, 'terms', '1.0', '2026-11-02T10:00:00Z');
  await acceptance(adminId, 'privacy', '1.0', '2026-11-02T10:00:00Z');
  await acceptance(tester.id, 'terms', '885.0', '2026-11-03T10:00:00Z');
  await prisma.auditLog.create({ data: { action: 'CREATE', entity: 'trace', actorId: tester.id } });

  const snapshot = await readSnapshot(prisma, TEST_SEED.adminEmail);
  summary = await resetDemoDatabase(prisma, snapshot, {
    demoPassword: 'test-demo-password-123',
    academyName: 'Academia Deportiva Demo S.A.C.',
    now: FIXED_NOW,
  });
}, 300_000);

afterAll(async () => {
  // The other files expect the database as the migrations leave it (no demo data, the
  // singleton rows): rebuild it like the global setup does.
  await prisma.$disconnect();
  await db.end();
  await rebuildTestDatabase();
});

describe('B34 demo:reset', () => {
  it('keeps the admin with the same password and only its latest acceptance per document', async () => {
    const admin = await prisma.user.findUniqueOrThrow({ where: { id: adminId } });
    expect(admin.passwordHash).toBe(adminHash);
    expect(admin.phone).toBeNull();
    const kept = await prisma.legalAcceptance.findMany({ orderBy: { documentId: 'asc' } });
    expect(kept.map((a) => [a.documentId, a.version, a.userId])).toEqual([
      ['privacy', '1.0', adminId],
      ['terms', '1.0', adminId],
    ]);
    expect(kept.find((a) => a.documentId === 'terms')?.acceptedAt.toISOString()).toBe(
      '2026-11-02T10:00:00.000Z',
    );
  });

  it('never copies real contact data: profile and acceptance snapshots use the demo contact', async () => {
    const dump = JSON.stringify(
      await prisma.legalAcceptance.findMany({ select: { profileSnapshot: true } }),
    );
    expect(dump).not.toContain('Ana Pérez Soto');
    expect(dump).not.toContain('academia-e2e.pe');
    expect(dump).not.toContain('12345678');
    expect(dump).toContain('contacto@example.com');
    expect(
      await scalar("SELECT count(*) AS n FROM academy_profile WHERE email LIKE '%academia-e2e%'"),
    ).toBe(0);
  });

  it('keeps license and profile, renamed, and drops every trace', async () => {
    const license = await prisma.subscriptionLicense.findMany();
    expect(license).toHaveLength(1);
    expect(license[0]?.activatedById).toBe(adminId);
    const profile = await prisma.academyProfile.findUniqueOrThrow({ where: { id: 1 } });
    expect(profile).toMatchObject({
      legalName: 'Academia Deportiva Demo S.A.C.',
      documentNumber: '20612538086',
      updatedById: adminId,
      ...DEMO_CONTACT,
    });
    expect(await scalar('SELECT count(*) AS n FROM audit_logs')).toBe(0);
    expect(
      await scalar("SELECT count(*) AS n FROM users WHERE username = 'root.admin@example.com'"),
    ).toBe(1);
  });

  it('loads the base demo plus the showcase year', async () => {
    const plan = buildShowcasePlan(TODAY);
    expect(summary.today).toBe(TODAY);
    expect(summary.sites).toBe(3);
    expect(summary.students).toBe(5 + plan.students.length);
    expect(summary.activeStudents).toBeLessThanOrEqual(80);
    expect(summary.attendances).toBeGreaterThan(1_000);
    expect(
      await scalar(`SELECT count(*) AS n FROM attendances WHERE session_date > DATE '${TODAY}'`),
    ).toBe(0);
    expect(await scalar('SELECT count(*) AS n FROM attendances WHERE checked_in_at > now()')).toBe(
      0,
    );
    expect(await scalar('SELECT count(*) AS n FROM makeup_credits')).toBeGreaterThan(0);
    expect(await scalar('SELECT count(*) AS n FROM enrollment_leaves')).toBe(1);
    expect(
      await scalar(
        "SELECT count(*) AS n FROM students WHERE status = 'WITHDRAWN' AND left_at IS NOT NULL",
      ),
    ).toBe(8);
    expect(
      await scalar(`SELECT count(DISTINCT date_trunc('month', paid_at)) AS n FROM payments`),
    ).toBeGreaterThanOrEqual(11);
  });

  it('money adds up and receipts follow the date per site', async () => {
    expect(
      await scalar(`SELECT count(*) AS n FROM payments p
      WHERE p.amount <> (SELECT sum(a.amount) FROM payment_allocations a WHERE a.payment_id = p.id)`),
    ).toBe(0);
    expect(
      await scalar(`SELECT count(*) AS n FROM charges c
      WHERE c.amount_paid <> COALESCE((SELECT sum(a.amount) FROM payment_allocations a WHERE a.charge_id = c.id), 0)`),
    ).toBe(0);
    expect(
      await scalar(`SELECT count(*) AS n FROM (
      SELECT receipt_number, s.code || '-' || lpad((row_number() OVER (PARTITION BY p.site_id ORDER BY p.paid_at, p.id))::text, 6, '0') AS expected
      FROM payments p JOIN sites s ON s.id = p.site_id) x WHERE receipt_number <> expected`),
    ).toBe(0);
    expect(
      await scalar(`SELECT count(*) AS n FROM sequences q
      WHERE q.name = 'receipt' AND q.value <> (SELECT count(*) FROM payments p WHERE p.site_id = q.site_id)`),
    ).toBe(0);
    expect(
      await scalar(
        "SELECT count(*) AS n FROM charges WHERE status = 'PENDING' AND due_date < DATE '2026-11-06'",
      ),
    ).toBeGreaterThan(0);
  });

  it('can run again on the demo it built (same day, same data)', async () => {
    const snapshot = await readSnapshot(prisma, TEST_SEED.adminEmail);
    const again = await resetDemoDatabase(prisma, snapshot, {
      demoPassword: 'test-demo-password-123',
      now: FIXED_NOW,
    });
    expect(again).toEqual(summary);
    const profile = await prisma.academyProfile.findUniqueOrThrow({ where: { id: 1 } });
    expect(profile.legalName).toBe('Academia Deportiva Demo S.A.C.');
  }, 300_000);
});
