import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../../infra/config/env.schema.js';
import { RedisService } from '../../infra/redis/redis.service.js';
import { MemoryRateStore } from './memory-store.js';
import { hashIdentity, RateLimitService } from './rate-limit.service.js';

describe('MemoryRateStore', () => {
  it('counts within a window and resets after it', () => {
    const store = new MemoryRateStore();
    expect(store.hit('k', 60, 0).count).toBe(1);
    expect(store.hit('k', 60, 1_000)).toEqual({ count: 2, ttlSeconds: 59 });
    expect(store.hit('k', 60, 61_000).count).toBe(1);
  });

  it('stays bounded under many keys', () => {
    const store = new MemoryRateStore(100);
    for (let i = 0; i < 1_000; i++) store.hit(`k${i}`, 60, 0);
    expect(store.size).toBeLessThanOrEqual(100);
  });
});

describe('RateLimitService with Redis down', () => {
  // Nothing listens on port 1: every Redis command fails fast → memory fallback.
  const redis = new RedisService(
    loadConfig({
      NODE_ENV: 'test',
      APP_URL: 'http://localhost:3000',
      DATABASE_URL: 'postgresql://u:p@localhost:5433/db',
      REDIS_URL: 'redis://127.0.0.1:1',
      JWT_ACCESS_SECRET: 'unit-test-access-secret-0123456789abcdef',
      QR_SIGNING_PRIVATE_KEY: 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA',
    }),
  );
  const limiter = new RateLimitService(redis);
  afterAll(async () => redis.onModuleDestroy());

  it('still enforces the limit (fails closed per instance, never throws)', async () => {
    const rule = { name: 't', limit: 2, windowSeconds: 60 };
    expect((await limiter.hit(rule, 'ip:1')).allowed).toBe(true);
    expect((await limiter.hit(rule, 'ip:1')).allowed).toBe(true);
    const third = await limiter.hit(rule, 'ip:1');
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSeconds).toBeGreaterThan(0);
  }, 15_000);

  it('hashes personal identifiers', () => {
    expect(hashIdentity('ana@example.com')).toMatch(/^[0-9a-f]{32}$/);
    expect(hashIdentity('ana@example.com')).not.toContain('ana');
  });
});
