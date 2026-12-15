import pg from 'pg';
import type { SeedOptions } from '../prisma/seed/run.js';
import { createPrismaClient } from '../src/client.js';
import type { PrismaClient } from '../src/generated/prisma/client.js';
import { testDatabaseUrl } from './global-setup.js';

export const FIXED_NOW = new Date('2026-11-06T15:00:00.000Z'); // 10:00 in Lima

export const TEST_SEED: SeedOptions = {
  adminEmail: 'Root.Admin@Example.com',
  adminPassword: 'test-admin-password-123',
  adminFirstName: 'Root',
  adminLastName: 'Admin',
  demo: true,
  demoPassword: 'test-demo-password-123',
  production: false,
  now: FIXED_NOW,
};

export function prismaForTests(): PrismaClient {
  return createPrismaClient(testDatabaseUrl());
}

export function pgForTests(): pg.Client {
  return new pg.Client({ connectionString: testDatabaseUrl() });
}

/** Runs `fn` inside a transaction that is always rolled back (keeps tests independent). */
export async function inRollback(client: pg.Client, fn: () => Promise<void>): Promise<void> {
  await client.query('BEGIN');
  try {
    await fn();
  } finally {
    await client.query('ROLLBACK');
  }
}

/** Expects `sql` to fail with the given SQLSTATE (inside a savepoint so the tx stays usable). */
export async function expectSqlError(
  client: pg.Client,
  sql: string,
  params: unknown[],
  code: string,
): Promise<void> {
  await client.query('SAVEPOINT expect_error');
  let caught: unknown;
  try {
    await client.query(sql, params);
  } catch (error) {
    caught = error;
  }
  await client.query('ROLLBACK TO SAVEPOINT expect_error');
  if (!caught) throw new Error(`expected SQLSTATE ${code}, but the statement succeeded: ${sql}`);
  const actual = (caught as { code?: string }).code;
  if (actual !== code)
    throw new Error(`expected SQLSTATE ${code}, got ${actual}: ${(caught as Error).message}`);
}

/** B39: password of alq_app in local/CI test clusters only (roles.sql needs >= 24 chars). */
export const TEST_APP_DB_PASSWORD = 'test-only-alq-app-password-0123456789';

/**
 * B39: runs prisma/deploy/roles.sql on the test database (as the owner), like deploy-db.mjs,
 * and returns the connection string of alq_app (LOGIN, no BYPASSRLS).
 */
export async function ensureAppRole(): Promise<string> {
  const { readFile } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const sql = await readFile(join(import.meta.dirname, '..', 'prisma/deploy/roles.sql'), 'utf8');
  const owner = new pg.Client({ connectionString: testDatabaseUrl() });
  await owner.connect();
  try {
    await owner.query('BEGIN');
    await owner.query(`SELECT set_config('alq.app_password', $1, true)`, [TEST_APP_DB_PASSWORD]);
    await owner.query(sql);
    await owner.query('COMMIT');
  } catch (error) {
    await owner.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await owner.end();
  }
  const url = new URL(testDatabaseUrl());
  url.username = 'alq_app';
  url.password = TEST_APP_DB_PASSWORD;
  return url.toString();
}
