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
