// B34 · `pnpm demo:reset` (repo root) = `pnpm --filter @alq/database demo:reset`.
// Recreates the LOCAL demo database (`<dev database>_demo`, or DEMO_DATABASE_URL) with fresh
// sample data, keeping only the system admin (same password), the academy profile, the license,
// the plan catalog and the admin's legal acceptances, read from the development database.
// Asks to type RECREAR (or pass --yes). Start the demo afterwards with `pnpm demo:dev`.
import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import pg from 'pg';
import { createPrismaClient } from '../src/client.js';
import {
  assertDemoTargets,
  CONFIRM_WORD,
  type DbTarget,
  demoDatabaseUrl,
  maintenanceUrl,
  parseDbUrl,
} from './demo/guards.js';
import { resetDemoDatabase } from './demo/reset.js';
import { readSnapshot } from './demo/snapshot.js';

const PACKAGE_DIR = join(import.meta.dirname, '..');
const DEFAULT_ACADEMY_NAME = 'Academia Deportiva Demo S.A.C.';

async function confirm(target: DbTarget, adminEmail: string): Promise<boolean> {
  if (process.argv.includes('--yes')) return true;
  if (!process.stdin.isTTY) {
    console.error('demo: no terminal to confirm; run it yourself or pass --yes');
    return false;
  }
  console.log(`\nSe va a BORRAR y volver a crear la base de la demo "${target.database}".`);
  console.log(
    `Se conservan ${adminEmail} (misma contraseña), el perfil, la licencia y los documentos aceptados.`,
  );
  console.log('La base de desarrollo y la de pruebas no se tocan.\n');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`Escribe ${CONFIRM_WORD} para continuar: `);
  rl.close();
  return answer.trim() === CONFIRM_WORD;
}

async function ensureDatabase(target: DbTarget): Promise<boolean> {
  const client = new pg.Client({ connectionString: maintenanceUrl(target.url) });
  await client.connect();
  try {
    const found = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      target.database,
    ]);
    if (found.rowCount) return false;
    // The name was validated by parseDbUrl (lowercase letters, digits and _ only).
    await client.query(`CREATE DATABASE "${target.database}"`);
    return true;
  } finally {
    await client.end();
  }
}

function migrate(target: DbTarget): void {
  const prismaBin = join(PACKAGE_DIR, 'node_modules', '.bin', 'prisma');
  const result = spawnSync(prismaBin, ['migrate', 'deploy'], {
    cwd: PACKAGE_DIR,
    stdio: 'inherit',
    env: { ...process.env, DIRECT_URL: target.url, DATABASE_URL: target.url },
  });
  if (result.status !== 0)
    throw new Error('demo: prisma migrate deploy failed on the demo database');
}

async function main(): Promise<void> {
  const sourceUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? '';
  if (!sourceUrl) throw new Error('demo: DIRECT_URL is not set (packages/database/.env)');
  const source = parseDbUrl(sourceUrl, 'DIRECT_URL');
  const target = parseDbUrl(
    demoDatabaseUrl(sourceUrl, process.env.DEMO_DATABASE_URL),
    'DEMO_DATABASE_URL',
  );
  assertDemoTargets(source, target, process.env);
  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? '';
  if (!adminEmail) throw new Error('demo: SEED_ADMIN_EMAIL is not set (packages/database/.env)');
  if (!(await confirm(target, adminEmail))) {
    console.log('demo: cancelled, nothing was changed');
    process.exitCode = 1;
    return;
  }

  const created = await ensureDatabase(target);
  console.log(`demo: database ${target.database} ${created ? 'created' : 'found'}`);
  migrate(target);

  const sourceDb = createPrismaClient(source.url);
  const targetDb = createPrismaClient(target.url);
  try {
    const snapshot = await readSnapshot(sourceDb, adminEmail);
    const summary = await resetDemoDatabase(targetDb, snapshot, {
      demoPassword: process.env.SEED_DEMO_PASSWORD ?? '',
      // Unset: a neutral name for the demo; set to an empty value to keep the original one.
      academyName: process.env.DEMO_ACADEMY_NAME ?? DEFAULT_ACADEMY_NAME,
    });
    console.log(
      `demo: OK (today in Lima: ${summary.today}) · ${summary.tablesEmptied} tables emptied · ` +
        `${summary.sites} sites · ${summary.students} students (${summary.activeStudents} active) · ` +
        `${summary.payments} payments · ${summary.attendances} attendances · ` +
        `license ${snapshot.license ? 'kept' : 'none'} · ${snapshot.acceptances.length} legal acceptances kept`,
    );
    console.log('demo: start it with `pnpm demo:dev` (stop `pnpm dev` first)');
  } finally {
    await sourceDb.$disconnect();
    await targetDb.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
