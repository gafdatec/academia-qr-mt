// B34 · Rebuilds the demo database in ONE transaction: empties every table (the traces left by
// tests and trials included), puts back the snapshot of the development database, then the
// base demo seed and the showcase year of history. A failure leaves the demo as it was.
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { limaToday } from '../seed/dates.js';
import { hashPassword } from '../seed/options.js';
import { seedDemo } from '../seed/run.js';
import { seedShowcase } from '../seed/showcase/index.js';
import { quoteTable } from './guards.js';
import { type DemoSnapshot, type RestoreOptions, restoreSnapshot } from './snapshot.js';

export interface ResetOptions extends RestoreOptions {
  demoPassword: string;
  now?: Date;
}

export interface ResetSummary {
  today: string;
  tablesEmptied: number;
  sites: number;
  students: number;
  activeStudents: number;
  payments: number;
  attendances: number;
}

export async function resetDemoDatabase(
  target: PrismaClient,
  snapshot: DemoSnapshot,
  opts: ResetOptions,
): Promise<ResetSummary> {
  if (opts.demoPassword.length < 12) {
    throw new Error('demo: SEED_DEMO_PASSWORD must have at least 12 characters');
  }
  const now = opts.now ?? new Date();
  const today = limaToday(now);
  const demoHash = await hashPassword(opts.demoPassword);

  return target.$transaction(
    async (tx) => {
      const tables = await tx.$queryRaw<Array<{ tablename: string }>>`
        SELECT tablename FROM pg_tables
        WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
        ORDER BY tablename`;
      if (tables.length > 0) {
        // TRUNCATE is not a row change: the append-only triggers (audit, legal) do not apply,
        // which is wanted here: the demo starts without anyone's history.
        await tx.$executeRawUnsafe(
          `TRUNCATE TABLE ${tables.map((t) => quoteTable(t.tablename)).join(', ')} RESTART IDENTITY CASCADE`,
        );
      }
      await restoreSnapshot(tx, snapshot, opts);
      await seedDemo(tx, demoHash, today, now);
      await seedShowcase(tx, demoHash, today, now);
      // One query at a time: an interactive transaction runs its queries in order.
      const sites = await tx.site.count();
      const students = await tx.student.count();
      const activeStudents = await tx.student.count({ where: { status: 'ACTIVE' } });
      const payments = await tx.payment.count();
      const attendances = await tx.attendance.count();
      return {
        today,
        tablesEmptied: tables.length,
        sites,
        students,
        activeStudents,
        payments,
        attendances,
      };
    },
    { maxWait: 10_000, timeout: 300_000 },
  );
}
