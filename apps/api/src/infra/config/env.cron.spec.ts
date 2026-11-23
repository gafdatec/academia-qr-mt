import { describe, expect, it } from 'vitest';
import { InvalidEnvironmentError, loadConfig, type RawEnv } from './env.schema.js';

const base: RawEnv = {
  APP_URL: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://u:secret-db-pw@localhost:5433/academia_qr',
  REDIS_URL: 'redis://:secret-redis-pw@localhost:6380',
  JWT_ACCESS_SECRET: 'dev-only-access-secret-0123456789abcdef',
  QR_SIGNING_PRIVATE_KEY: 'q8m1Vz3x0bYb2l9Kc4Qf7Rr6Ss5Tt4Uu3Vv2Ww1Xx0Y',
};
const CURRENT = 'Cr0nS3cr3t-new-0123456789abcdefghijklmnop';
const PREVIOUS = 'Cr0nS3cr3t-old-0123456789abcdefghijklmnop';

const errorOf = (env: RawEnv): InvalidEnvironmentError => {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof InvalidEnvironmentError) return error;
    throw error;
  }
  throw new Error('expected loadConfig to throw');
};

/** B20 · rotation of the cron secret (docs/deploy/railway.md §8). */
describe('B20 CRON_SECRET_PREVIOUS', () => {
  it('is optional and kept as given', () => {
    expect(loadConfig({ ...base, CRON_SECRET: CURRENT }).CRON_SECRET_PREVIOUS).toBeUndefined();
    const config = loadConfig({ ...base, CRON_SECRET: CURRENT, CRON_SECRET_PREVIOUS: PREVIOUS });
    expect(config.CRON_SECRET_PREVIOUS).toBe(PREVIOUS);
  });

  it('must have 32 characters, differ from CRON_SECRET and come with it (never echoed)', () => {
    const short = errorOf({ ...base, CRON_SECRET: CURRENT, CRON_SECRET_PREVIOUS: 'short-old' });
    expect(short.problems).toContain('CRON_SECRET_PREVIOUS: must have at least 32 characters');
    const same = errorOf({ ...base, CRON_SECRET: CURRENT, CRON_SECRET_PREVIOUS: CURRENT });
    expect(same.problems).toContain(
      'CRON_SECRET_PREVIOUS: must differ from CRON_SECRET (it is the old value during a rotation)',
    );
    expect(same.message).not.toContain(CURRENT);
    expect(errorOf({ ...base, CRON_SECRET_PREVIOUS: PREVIOUS }).problems).toContain(
      'CRON_SECRET_PREVIOUS: requires CRON_SECRET (the new value)',
    );
  });
});
