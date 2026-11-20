import { afterAll, describe, expect, it } from 'vitest';
import { pgForTests, prismaForTests } from './helpers.js';

// B4: @prisma/adapter-pg ignores the UTC offset of timestamptz values, so the database
// session TimeZone MUST be UTC (migration 20261107000000_database_timezone_utc).
describe('database timezone', () => {
  const prisma = prismaForTests();
  afterAll(async () => prisma.$disconnect());

  it('new sessions default to UTC', async () => {
    const db = pgForTests();
    await db.connect();
    try {
      const { rows } = await db.query<{ tz: string }>(`SELECT current_setting('TimeZone') AS tz`);
      expect(rows[0]?.tz).toBe('UTC');
    } finally {
      await db.end();
    }
  });

  it('SQL now() read through Prisma matches the real clock', async () => {
    const rows = await prisma.$queryRaw<{ now: Date }[]>`SELECT now() AS now`;
    const drift = Math.abs((rows[0]?.now.getTime() ?? 0) - Date.now());
    expect(drift).toBeLessThan(60_000);
  });
});
