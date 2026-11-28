import { describe, expect, it } from 'vitest';
import { InvalidEnvironmentError, loadConfig, type RawEnv } from './env.schema.js';

const base: RawEnv = {
  APP_URL: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://u:secret-db-pw@localhost:5433/academia_qr',
  REDIS_URL: 'redis://:secret-redis-pw@localhost:6380',
  JWT_ACCESS_SECRET: 'dev-only-access-secret-0123456789abcdef',
  QR_SIGNING_PRIVATE_KEY: 'q8m1Vz3x0bYb2l9Kc4Qf7Rr6Ss5Tt4Uu3Vv2Ww1Xx0Y',
};

/** B30 · CATALOG_URL: the site's Pages Function by default, https only. */
describe('B30 CATALOG_URL', () => {
  it('defaults to the Acadexy site', () => {
    expect(loadConfig(base).CATALOG_URL).toBe('https://acadexy.app/api/catalogo');
  });

  it('accepts another https URL and refuses http or other schemes', () => {
    const url = 'https://staging.acadexy.app/api/catalogo';
    expect(loadConfig({ ...base, CATALOG_URL: url }).CATALOG_URL).toBe(url);
    for (const bad of ['http://acadexy.app/api/catalogo', 'file:///etc/passwd', 'not a url']) {
      expect(() => loadConfig({ ...base, CATALOG_URL: bad })).toThrow(InvalidEnvironmentError);
    }
  });
});
