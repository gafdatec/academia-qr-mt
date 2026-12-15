// B39 · the API e2e run as the production runtime role alq_app (no BYPASSRLS), so every e2e
// also exercises the RLS policies. The owner connection (DATABASE_URL of apps/api/.env or CI)
// prepares the role once with prisma/deploy/roles.sql, like deploy-db.mjs, and is kept only for
// what the API itself must never do (the cross-academy harness creates and removes academies).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

/** Password of alq_app in local and CI test databases only (same as packages/database tests). */
export const E2E_APP_DB_PASSWORD =
  process.env.E2E_APP_DB_PASSWORD || 'test-only-alq-app-password-0123456789';

const ROLES_SQL = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  '..',
  'packages',
  'database',
  'prisma',
  'deploy',
  'roles.sql',
);

/** DATABASE_URL as given (the owner). */
export function ownerDatabaseUrl(): string {
  const url = process.env.DATABASE_URL ?? '';
  if (!url) throw new Error('DATABASE_URL is required for the e2e (apps/api/.env or CI)');
  return url;
}

/** Same database, as alq_app. */
export function appDatabaseUrl(): string {
  const url = new URL(ownerDatabaseUrl());
  url.username = 'alq_app';
  url.password = E2E_APP_DB_PASSWORD;
  return url.toString();
}

/** Runs roles.sql as the owner (idempotent) and lifts the connection limit for parallel files. */
export async function prepareAppRole(): Promise<void> {
  const sql = readFileSync(ROLES_SQL, 'utf8');
  const owner = new pg.Client({ connectionString: ownerDatabaseUrl() });
  await owner.connect();
  try {
    await owner.query('BEGIN');
    await owner.query(`SELECT set_config('alq.app_password', $1, true)`, [E2E_APP_DB_PASSWORD]);
    await owner.query(sql);
    // roles.sql caps alq_app at 30 connections (production); e2e files run in parallel.
    await owner.query('ALTER ROLE alq_app CONNECTION LIMIT -1');
    await owner.query('COMMIT');
  } catch (error) {
    await owner.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await owner.end();
  }
}
