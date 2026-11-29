import { describe, expect, it } from 'vitest';
import { InvalidEnvironmentError, loadConfig, type RawEnv } from './env.schema.js';

const base: RawEnv = {
  APP_URL: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://u:secret-db-pw@localhost:5433/academia_qr',
  REDIS_URL: 'redis://:secret-redis-pw@localhost:6380',
  JWT_ACCESS_SECRET: 'dev-only-access-secret-0123456789abcdef',
  QR_SIGNING_PRIVATE_KEY: 'q8m1Vz3x0bYb2l9Kc4Qf7Rr6Ss5Tt4Uu3Vv2Ww1Xx0Y',
};

/** B32 · LICENSE_DELIVERY_TOKEN / LICENSE_DELIVERY_URL. */
describe('B32 license delivery env', () => {
  it('is off by default and pulls from the Acadexy site', () => {
    const c = loadConfig(base);
    expect(c.LICENSE_DELIVERY_TOKEN).toBeUndefined();
    expect(c.LICENSE_DELIVERY_URL).toBe('https://acadexy.app/api/licencia');
  });

  it('accepts a 43-char token and refuses anything else (never echoing it)', () => {
    const token = 'A'.repeat(43);
    expect(loadConfig({ ...base, LICENSE_DELIVERY_TOKEN: token }).LICENSE_DELIVERY_TOKEN).toBe(
      token,
    );
    for (const bad of ['short', `${token}=`, 'A'.repeat(44)]) {
      const error = (() => {
        try {
          loadConfig({ ...base, LICENSE_DELIVERY_TOKEN: bad });
          return null;
        } catch (e) {
          return e;
        }
      })();
      expect(error).toBeInstanceOf(InvalidEnvironmentError);
      expect(String(error)).not.toContain(bad);
    }
  });

  it('only https URLs without query or hash', () => {
    for (const bad of [
      'http://acadexy.app/api/licencia',
      'https://acadexy.app/api/licencia?instance=x',
      'https://acadexy.app/api/licencia#x',
    ]) {
      expect(() => loadConfig({ ...base, LICENSE_DELIVERY_URL: bad })).toThrow(
        InvalidEnvironmentError,
      );
    }
  });
});
