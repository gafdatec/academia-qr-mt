// B2 · Seed logic (importable by tests). Entry point: prisma/seed.ts
//
// - Base data (always): one SYSTEM_ADMIN from SEED_ADMIN_* env vars. Never overwrites an existing password.
// - Demo data (dev only): 2 sites, staff, groups, fee plans, guardians, students, charges,
//   payments, attendances. Refused when NODE_ENV=production. Skipped if site LIM-01 exists.
// - Everything runs in ONE transaction: a failed seed leaves the database untouched.
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { addDays, limaToday } from './dates.js';
import { seedCatalog } from './demo-catalog.js';
import { DEMO_GUARDIANS, DEMO_SITE_CODES } from './demo-data.js';
import { seedStudents } from './demo-students.js';
import { assertSeedOptions, hashPassword, type SeedOptions, type SeedSummary } from './options.js';
import type { Tx } from './types.js';

export { limaToday } from './dates.js';
export {
  ARGON2_OPTIONS,
  assertSeedOptions,
  hashPassword,
  type SeedOptions,
  type SeedSummary,
  seedOptionsFromEnv,
} from './options.js';

export async function runSeed(prisma: PrismaClient, opts: SeedOptions): Promise<SeedSummary> {
  assertSeedOptions(opts);
  const now = opts.now ?? new Date();
  const today = limaToday(now);
  const adminHash = await hashPassword(opts.adminPassword);
  const demoHash = opts.demo ? await hashPassword(opts.demoPassword ?? '') : null;

  return prisma.$transaction(
    async (tx) => {
      const adminCreated = await seedSystemAdmin(tx, opts, adminHash);
      let demoCreated = false;
      if (demoHash) {
        const existing = await tx.site.findUnique({
          where: { code: DEMO_SITE_CODES[0] },
          select: { id: true },
        });
        if (!existing) {
          await seedDemo(tx, demoHash, today, now);
          demoCreated = true;
        }
      }
      return { adminCreated, demoCreated, today };
    },
    { maxWait: 10_000, timeout: 120_000 },
  );
}

async function seedSystemAdmin(tx: Tx, opts: SeedOptions, passwordHash: string): Promise<boolean> {
  const email = opts.adminEmail.trim().toLowerCase();
  const existing = await tx.user.findUnique({ where: { username: email }, select: { role: true } });
  if (existing) {
    if (existing.role !== 'SYSTEM_ADMIN') {
      throw new Error(`seed: user ${email} already exists with role ${existing.role}`);
    }
    return false; // never overwrite an existing password
  }
  await tx.user.create({
    data: {
      username: email,
      email,
      passwordHash,
      role: 'SYSTEM_ADMIN',
      firstName: opts.adminFirstName,
      lastName: opts.adminLastName,
      mustChangePassword: true,
    },
  });
  return true;
}

/** B34: also used by `demo:reset` (showcase database). */
export async function seedDemo(
  tx: Tx,
  passwordHash: string,
  today: string,
  now: Date,
): Promise<void> {
  const catalog = await seedCatalog(tx, passwordHash, now);
  const receiptCounters = await seedStudents(tx, catalog, passwordHash, today, now);
  const { siteIds } = catalog;

  for (const [code, value] of receiptCounters) {
    const siteId = siteIds.get(code);
    if (siteId) await tx.sequence.create({ data: { siteId, name: 'receipt', value } });
  }

  // In-app notification for the guardian portal account (Valentina's fee is due soon).
  const rosa = await tx.user.findUnique({
    where: { username: DEMO_GUARDIANS.rosa.email },
    select: { id: true },
  });
  if (rosa) {
    await tx.notification.create({
      data: {
        userId: rosa.id,
        siteId: siteIds.get('LIM-02') ?? null,
        type: 'PAYMENT_DUE_SOON',
        title: 'Mensualidad por vencer',
        body: `La mensualidad de Valentina vence el ${addDays(today, 2)}.`,
      },
    });
  }
}
