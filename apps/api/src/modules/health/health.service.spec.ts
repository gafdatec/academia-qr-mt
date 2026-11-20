import { describe, expect, it } from 'vitest';
import type { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { RedisService } from '../../infra/redis/redis.service.js';
import { HealthService } from './health.service.js';

const service = (db: number | null, cache: number | null) =>
  new HealthService(
    { ping: async () => db } as unknown as PrismaService,
    { ping: async () => cache } as unknown as RedisService,
  );

describe('HealthService.readiness', () => {
  it('is ok when both dependencies answer', async () => {
    await expect(service(4, 1).readiness()).resolves.toEqual({
      status: 'ok',
      checks: { database: { status: 'up', latencyMs: 4 }, redis: { status: 'up', latencyMs: 1 } },
    });
  });

  it('is degraded (still ready) when only Redis is down', async () => {
    const report = await service(4, null).readiness();
    expect(report.status).toBe('degraded');
    expect(report.checks.redis).toEqual({ status: 'down' });
  });

  it('is down when the database is down', async () => {
    expect((await service(null, 1).readiness()).status).toBe('down');
  });
});
