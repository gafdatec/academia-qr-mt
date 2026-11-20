import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../config/env.schema.js';
import { buildRedisOptions, RedisService } from './redis.service.js';

const config = loadConfig({
  JWT_ACCESS_SECRET: 'unit-test-access-secret-0123456789abcdef',
  QR_SIGNING_PRIVATE_KEY: 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA',
  NODE_ENV: 'test',
  APP_URL: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://u:p@localhost:5433/db',
  // Nothing listens on port 1: Redis is "down".
  REDIS_URL: 'redis://127.0.0.1:1',
  LOG_LEVEL: 'silent',
});

describe('RedisService', () => {
  let service: RedisService | undefined;
  afterEach(async () => service?.onModuleDestroy());

  it('fails fast and lazily: no socket until used', () => {
    const options = buildRedisOptions(config);
    expect(options).toMatchObject({
      lazyConnect: true,
      commandTimeout: 1000,
      maxRetriesPerRequest: 1,
      keyPrefix: 'alq:',
    });
    service = new RedisService(config);
    expect(service.client.status).toBe('wait');
  });

  it('ping returns null (never throws) when Redis is unreachable', async () => {
    service = new RedisService(config);
    const started = Date.now();
    await expect(service.ping()).resolves.toBeNull();
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});
