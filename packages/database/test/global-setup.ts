// Integration tests: rebuild the TEST database from the migration files (exact SQL, in order).
// Engine-independent on purpose: `prisma migrate deploy` + drift check run in verify-b2.sh / CI.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const MIGRATIONS_DIR = join(import.meta.dirname, '..', 'prisma', 'migrations');

export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL ?? '';
  if (!url)
    throw new Error(
      'TEST_DATABASE_URL is required for integration tests (see packages/database/.env.example)',
    );
  const dbName = new URL(url).pathname.slice(1);
  if (!dbName.endsWith('_test')) {
    throw new Error(
      `Refusing to reset "${dbName}": the integration test database name must end with "_test"`,
    );
  }
  return url;
}

export default async function setup(): Promise<void> {
  await rebuildDatabase(testDatabaseUrl());
}

/** Drops everything in the database of `url` and runs the migration files (B41: also its own). */
export async function rebuildDatabase(url: string): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('DROP SCHEMA IF EXISTS public CASCADE');
    await client.query('DROP SCHEMA IF EXISTS extensions CASCADE');
    await client.query('CREATE SCHEMA public');
    const dirs = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    for (const dir of dirs) {
      const sql = readFileSync(join(MIGRATIONS_DIR, dir, 'migration.sql'), 'utf8');
      try {
        await client.query(sql); // whole script, like the native migration engine
      } catch (error) {
        throw new Error(
          `migration ${dir} failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  } finally {
    await client.end();
  }
}
