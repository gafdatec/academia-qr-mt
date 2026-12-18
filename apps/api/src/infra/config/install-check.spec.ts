import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { INSTANCE_ID_RE } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { envSchema, loadConfig, type RawEnv } from './env.schema.js';

/**
 * B26 · scripts/deploy/check-*.mjs are self-contained (no workspace build on GafdaTec's PC), so
 * their copies of the INSTANCE_ID rule and of the API production keys must not drift.
 */
const ROOT = resolve(import.meta.dirname, '../../../../..');
const load = async <T>(file: string): Promise<T> =>
  (await import(pathToFileURL(resolve(ROOT, 'scripts/deploy', file)).href)) as T;

interface CheckLib {
  INSTANCE_ID_RE: RegExp;
  RESERVED_IDS: string[];
  checkInstanceId(id: string): { level: string };
}
interface CheckPool {
  POOL_REQUIRED_KEYS: string[];
}
interface CheckVars {
  API_REQUIRED_KEYS: string[];
}

/** One valid production value per key the script requires (same shapes as env.schema.spec.ts). */
const VALUES: RawEnv = {
  NODE_ENV: 'production',
  PORT: '4000',
  APP_URL: 'https://academia-x.acadexy.app',
  CLIENT_IP_HEADER: 'x-real-ip',
  DATABASE_URL: 'postgresql://alq_app:secret-db-pw@postgres.railway.internal:5432/railway',
  DATABASE_POOL_MAX: '5',
  REDIS_URL: 'redis://default:secret-redis-pw@redis.railway.internal:6379',
  JWT_ACCESS_SECRET: 'Zq3v8Kp1Lm6Tn0Rx4Wb7Yc2Hd5Jf9Gs1Qa8Ue3Io6Pz0Mk4Nv7Bl2Cx5Dw9Ey3Ft',
  CRON_SECRET: 'Cr0nS3cr3t-prod-0123456789abcdefghijklmnop',
  QR_SIGNING_PRIVATE_KEY: 'p7n2Wa4y1cZc3m0Ld5Rg8Ss7Tt6Uu5Vv4Ww3Xx2Yy1Z',
  STORAGE_DRIVER: 's3',
  S3_ENDPOINT: 'https://storage.example.com',
  S3_BUCKET: 'student-photos-a1b2',
  S3_REGION: 'auto',
  S3_ACCESS_KEY_ID: 'tid_access_key_0123',
  S3_SECRET_ACCESS_KEY: 'secret-bucket-key-0123456789',
  MAIL_PROVIDER: 'resend',
  RESEND_API_KEY: 're_secret_key_0123456789abcdef',
  MAIL_FROM: 'Academia X <academia-x@notificaciones.acadexy.app>',
  INSTANCE_ID: 'academia-x',
  LICENSE_PUBLIC_KEY: 'Lc8m1Vz3x0bYb2l9Kc4Qf7Rr6Ss5Tt4Uu3Vv2Ww1Xx0',
};

describe('B26 install check scripts', () => {
  it('use the same INSTANCE_ID rule as @alq/shared', async () => {
    const lib = await load<CheckLib>('check-lib.mjs');
    expect(lib.INSTANCE_ID_RE.source).toBe(INSTANCE_ID_RE.source);
    expect(lib.INSTANCE_ID_RE.flags).toBe(INSTANCE_ID_RE.flags);
    expect(lib.checkInstanceId('academia-x').level).toBe('PASS');
    expect(lib.checkInstanceId('demo').level).toBe('FAIL');
    expect(lib.checkInstanceId('Academia_X').level).toBe('FAIL');
  });

  it('list the reserved subdomains of docs/deploy/railway.md', async () => {
    const lib = await load<CheckLib>('check-lib.mjs');
    const doc = readFileSync(resolve(ROOT, 'docs/deploy/railway.md'), 'utf8');
    for (const id of lib.RESERVED_IDS) expect(doc).toContain(`\`${id}\``);
  });

  it('only require keys the API schema knows', async () => {
    const { API_REQUIRED_KEYS } = await load<CheckVars>('check-vars.mjs');
    const known = Object.keys(envSchema.in.shape); // envSchema = object → transform (a pipe)
    for (const key of API_REQUIRED_KEYS) expect(known).toContain(key);
  });

  it('require every key a production API needs to boot', async () => {
    const { API_REQUIRED_KEYS } = await load<CheckVars>('check-vars.mjs');
    const env = Object.fromEntries(API_REQUIRED_KEYS.map((k) => [k, VALUES[k]]));
    expect(Object.values(env).every((v) => typeof v === 'string')).toBe(true);
    // A new key required in production (a later task) makes this throw: add it to the script.
    expect(() => loadConfig(env)).not.toThrow();
  });

  it('B42 · the keys check-pool.mjs requires are enough to boot a pool in production', async () => {
    const { POOL_REQUIRED_KEYS } = await load<CheckPool>('check-pool-lib.mjs');
    const values: RawEnv = {
      ...VALUES,
      APP_URL: 'https://acadexy.app',
      INSTANCE_ID: 'acadexy-pool',
      TENANCY_MODE: 'pool',
      TRIAL_SIGNUP_TOKEN: 'trial-signup-token-0123456789abcdefghij',
      PROVISIONING_PUBLIC_KEY: 'Lc8m1Vz3x0bYb2l9Kc4Qf7Rr6Ss5Tt4Uu3Vv2Ww1Xx0',
    };
    const env = Object.fromEntries(POOL_REQUIRED_KEYS.map((k) => [k, values[k]]));
    expect(Object.values(env).every((v) => typeof v === 'string')).toBe(true);
    expect(loadConfig(env).TENANCY_MODE).toBe('pool');
  });
});
