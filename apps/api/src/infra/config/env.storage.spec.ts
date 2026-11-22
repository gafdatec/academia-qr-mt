import { describe, expect, it } from 'vitest';
import { InvalidEnvironmentError, loadConfig, type RawEnv } from './env.schema.js';

const base: RawEnv = {
  APP_URL: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://u:secret-db-pw@localhost:5433/academia_qr',
  REDIS_URL: 'redis://:secret-redis-pw@localhost:6380',
  JWT_ACCESS_SECRET: 'dev-only-access-secret-0123456789abcdef',
  QR_SIGNING_PRIVATE_KEY: 'q8m1Vz3x0bYb2l9Kc4Qf7Rr6Ss5Tt4Uu3Vv2Ww1Xx0Y',
};

const prod: RawEnv = {
  NODE_ENV: 'production',
  APP_URL: 'https://asistencia.example.com',
  DATABASE_URL: 'postgresql://u:secret-db-pw@db.example.com:6543/postgres',
  REDIS_URL: 'rediss://default:secret-redis-pw@cache.example.com:6379',
  JWT_ACCESS_SECRET: 'Zq3v8Kp1Lm6Tn0Rx4Wb7Yc2Hd5Jf9Gs1Qa8Ue3Io6Pz0Mk4Nv7Bl2Cx5Dw9Ey3Ft',
  STORAGE_DRIVER: 's3',
  S3_ENDPOINT: 'https://storage.example.com',
  S3_BUCKET: 'student-photos-a1b2',
  S3_ACCESS_KEY_ID: 'tid_access_key_0123',
  S3_SECRET_ACCESS_KEY: 'secret-bucket-key-0123456789',
  QR_SIGNING_PRIVATE_KEY: 'p7n2Wa4y1cZc3m0Ld5Rg8Ss7Tt6Uu5Vv4Ww3Xx2Yy1Z',
  CRON_SECRET: 'Cr0nS3cr3t-prod-0123456789abcdefghijklmnop',
  MAIL_PROVIDER: 'mailtrap',
  MAILTRAP_API_TOKEN: 'mailtrap-secret-token-0123456789',
  MAIL_FROM: 'no-responder@asistencia.example.com',
  INSTANCE_ID: 'academia-prod',
  LICENSE_PUBLIC_KEY: 'Lc8m1Vz3x0bYb2l9Kc4Qf7Rr6Ss5Tt4Uu3Vv2Ww1Xx0',
};

const errorOf = (env: RawEnv): InvalidEnvironmentError => {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof InvalidEnvironmentError) return error;
    throw error;
  }
  throw new Error('expected loadConfig to throw');
};

describe('B6/B14 storage, Railway network and client IP (env.storage.ts)', () => {
  it('B14: accepts plain redis:// in production only on the Railway private network', () => {
    const railway = 'redis://default:secret-redis-pw@redis.railway.internal:6379';
    expect(loadConfig({ ...prod, REDIS_URL: railway }).REDIS_URL).toBe(railway);
    for (const host of ['redis.railway.internal.evil.com', 'railway.internal', 'evil.com']) {
      expect(errorOf({ ...prod, REDIS_URL: `redis://default:p@${host}:6379` }).problems[0]).toMatch(
        /^REDIS_URL: must use TLS/,
      );
    }
  });

  it('B14: CLIENT_IP_HEADER only accepts x-real-ip', () => {
    expect(loadConfig({ ...prod, CLIENT_IP_HEADER: 'x-real-ip' }).CLIENT_IP_HEADER).toBe(
      'x-real-ip',
    );
    expect(loadConfig(prod).CLIENT_IP_HEADER).toBeUndefined();
    expect(errorOf({ ...prod, CLIENT_IP_HEADER: 'x-forwarded-for' }).problems[0]).toMatch(
      /^CLIENT_IP_HEADER/,
    );
  });

  it('defaults to the local driver and the private photos bucket', () => {
    expect(loadConfig(base)).toMatchObject({
      STORAGE_DRIVER: 'local',
      STORAGE_PHOTOS_BUCKET: 'student-photos',
      STORAGE_SIGNED_URL_TTL_SECONDS: 300,
    });
  });

  it('s3 driver needs endpoint, bucket and credentials; values are never printed', () => {
    const error = errorOf({ ...base, STORAGE_DRIVER: 's3' });
    expect(error.problems).toEqual([
      'S3_ENDPOINT: is required with STORAGE_DRIVER=s3',
      'S3_BUCKET: is required with STORAGE_DRIVER=s3',
      'S3_ACCESS_KEY_ID: is required with STORAGE_DRIVER=s3',
      'S3_SECRET_ACCESS_KEY: is required with STORAGE_DRIVER=s3',
    ]);
    const prodError = errorOf({ ...prod, S3_ENDPOINT: 'http://storage.example.com' });
    expect(prodError.problems).toEqual(['S3_ENDPOINT: must use https in production']);
    expect(prodError.message).not.toContain('secret-bucket-key');
    expect(errorOf({ ...prod, S3_ENDPOINT: 'https://storage.example.com/x' }).problems).toEqual([
      'S3_ENDPOINT: must be an origin without path',
    ]);
  });

  it('groups the bucket settings (virtual-hosted, region auto by default)', () => {
    expect(loadConfig(prod).S3).toEqual({
      endpoint: 'https://storage.example.com',
      bucket: 'student-photos-a1b2',
      region: 'auto',
      accessKeyId: 'tid_access_key_0123',
      secretAccessKey: 'secret-bucket-key-0123456789',
      urlStyle: 'virtual',
    });
    expect(loadConfig(base).S3).toBeNull();
    expect(loadConfig(base)).not.toHaveProperty('S3_SECRET_ACCESS_KEY');
  });

  it('production refuses the local driver and bad bucket names', () => {
    expect(errorOf({ ...prod, STORAGE_DRIVER: 'local' }).problems).toContain(
      'STORAGE_DRIVER: must be s3 in production',
    );
    expect(errorOf({ ...base, STORAGE_PHOTOS_BUCKET: '../x' }).problems[0]).toMatch(
      /^STORAGE_PHOTOS_BUCKET/,
    );
    expect(errorOf({ ...prod, S3_BUCKET: 'Bad_Bucket' }).problems[0]).toMatch(/^S3_BUCKET/);
  });
});
