import { BRAND } from '@alq/shared';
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
  MAIL_PROVIDER: 'resend',
  RESEND_API_KEY: 're_secret_key_0123456789abcdef',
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

describe('loadConfig', () => {
  it('applies development defaults', () => {
    const config = loadConfig(base);
    expect(config).toMatchObject({
      NODE_ENV: 'development',
      PORT: 4000,
      LOG_LEVEL: 'debug',
      DATABASE_POOL_MAX: 5,
      REDIS_KEY_PREFIX: 'alq:',
      TRUST_PROXY: 0,
      SWAGGER_ENABLED: true,
    });
    expect(Object.isFrozen(config)).toBe(true);
  });

  it('B40: dedicated by default; a pool refuses what only a dedicated installation uses', () => {
    expect(loadConfig(base).TENANCY_MODE).toBe('dedicated');
    const pool = { ...base, TENANCY_MODE: 'pool' };
    expect(loadConfig(pool).TENANCY_MODE).toBe('pool');
    expect(errorOf({ ...base, TENANCY_MODE: 'shared' }).message).toContain('TENANCY_MODE');
    expect(errorOf({ ...pool, DEPLOYMENT_ACADEMY_SLUG: 'abc' }).message).toContain(
      'DEPLOYMENT_ACADEMY_SLUG',
    );
    expect(errorOf({ ...pool, LICENSE_TOKEN: 'ALQL1.x' }).message).toContain('LICENSE_TOKEN');
    expect(errorOf({ ...pool, APP_URL: 'https://acadexy.app/x' }).message).toContain('APP_URL');
  });

  it('B39: deployment academy slug and no transaction pooler', () => {
    expect(loadConfig(base).DEPLOYMENT_ACADEMY_SLUG).toBeUndefined();
    expect(
      loadConfig({ ...base, DEPLOYMENT_ACADEMY_SLUG: 'mi-academia' }).DEPLOYMENT_ACADEMY_SLUG,
    ).toBe('mi-academia');
    expect(errorOf({ ...base, DEPLOYMENT_ACADEMY_SLUG: 'Mala_' }).message).toContain(
      'DEPLOYMENT_ACADEMY_SLUG',
    );
    const pooled = errorOf({ ...base, DATABASE_URL: 'postgresql://u:p@db:6543/x?pgbouncer=true' });
    expect(pooled.message).toContain('DATABASE_URL');
    expect(pooled.message).not.toContain('u:p@');
  });

  it('uses production defaults: info logs and no Swagger', () => {
    expect(loadConfig(prod)).toMatchObject({ LOG_LEVEL: 'info', SWAGGER_ENABLED: false });
  });

  it('treats empty strings as unset and coerces numbers and booleans', () => {
    const config = loadConfig({ ...base, PORT: '4100', LOG_LEVEL: '', SWAGGER_ENABLED: '0' });
    expect(config.PORT).toBe(4100);
    expect(config.LOG_LEVEL).toBe('debug');
    expect(config.SWAGGER_ENABLED).toBe(false);
  });

  it('drops unknown keys', () => {
    expect(loadConfig({ ...base, SOMETHING_ELSE: 'x' })).not.toHaveProperty('SOMETHING_ELSE');
  });

  it('lists every missing key', () => {
    const error = errorOf({});
    expect(error.problems).toEqual(
      expect.arrayContaining([
        'APP_URL: is required',
        'DATABASE_URL: is required',
        'REDIS_URL: is required',
      ]),
    );
  });

  it('rejects wrong URL protocols and out-of-range numbers', () => {
    const error = errorOf({
      ...base,
      DATABASE_URL: 'mysql://u:p@h/db',
      REDIS_URL: 'http://h',
      PORT: '70000',
      DATABASE_POOL_MAX: '0',
    });
    const keys = error.problems.map((p) => p.split(':')[0]);
    expect(keys).toEqual(
      expect.arrayContaining(['DATABASE_URL', 'REDIS_URL', 'PORT', 'DATABASE_POOL_MAX']),
    );
  });

  it('enforces https, TLS Redis and no Swagger in production', () => {
    const error = errorOf({
      ...prod,
      APP_URL: 'http://asistencia.example.com',
      REDIS_URL: 'redis://default:secret-redis-pw@cache.example.com:6379',
      SWAGGER_ENABLED: 'true',
    });
    expect(error.problems).toEqual([
      'APP_URL: must use https in production',
      'REDIS_URL: must use TLS (rediss://) in production, except on the Railway private network',
      'SWAGGER_ENABLED: Swagger must not be enabled in production',
    ]);
  });

  it('never includes values (secrets) in the error message', () => {
    const error = errorOf({ ...base, APP_URL: 'not a url', PORT: 'abc' });
    expect(error.message).not.toContain('secret-db-pw');
    expect(error.message).not.toContain('secret-redis-pw');
    expect(error.message).not.toContain('not a url');
    expect(error.message).not.toContain('abc');
  });

  describe('B8 QR signing key', () => {
    it('is required and must be 32 bytes of base64url, never echoed', () => {
      const { QR_SIGNING_PRIVATE_KEY: _omit, ...without } = base;
      expect(errorOf(without).problems).toContain('QR_SIGNING_PRIVATE_KEY: is required');
      const error = errorOf({ ...base, QR_SIGNING_PRIVATE_KEY: 'secret+qr/key==' });
      expect(error.problems).toContain(
        'QR_SIGNING_PRIVATE_KEY: must be 32 bytes in base64url (43 characters)',
      );
      expect(error.message).not.toContain('secret+qr');
    });
  });

  describe('B9 offline sync', () => {
    it('OFFLINE_MAX_AGE_HOURS defaults to 72 and must be 1-168 hours', () => {
      expect(loadConfig(base).OFFLINE_MAX_AGE_HOURS).toBe(72);
      expect(loadConfig({ ...base, OFFLINE_MAX_AGE_HOURS: '24' }).OFFLINE_MAX_AGE_HOURS).toBe(24);
      for (const bad of ['0', '169', 'abc']) {
        expect(
          errorOf({ ...base, OFFLINE_MAX_AGE_HOURS: bad }).problems.some((p) =>
            p.startsWith('OFFLINE_MAX_AGE_HOURS:'),
          ),
        ).toBe(true);
      }
    });
  });

  describe('B4 auth keys', () => {
    it('requires JWT_ACCESS_SECRET with >= 32 chars and applies token TTL defaults', () => {
      const { JWT_ACCESS_SECRET: _omit, ...withoutSecret } = base;
      expect(errorOf(withoutSecret).problems).toContain('JWT_ACCESS_SECRET: is required');
      expect(errorOf({ ...base, JWT_ACCESS_SECRET: 'short' }).problems).toContain(
        'JWT_ACCESS_SECRET: must have at least 32 characters',
      );
      expect(loadConfig(base)).toMatchObject({
        JWT_ACCESS_TTL_SECONDS: 900,
        REFRESH_TOKEN_TTL_DAYS: 7,
      });
    });

    it('rejects placeholder or short JWT secrets in production without printing them', () => {
      const error = errorOf({
        ...prod,
        JWT_ACCESS_SECRET: 'dev-only-access-secret-0123456789abcdef',
      });
      expect(error.problems.join()).toContain(
        'JWT_ACCESS_SECRET: must be a random production secret',
      );
      expect(error.message).not.toContain('dev-only-access-secret');
      expect(() => loadConfig(prod)).not.toThrow();
    });

    it('bounds the token lifetimes', () => {
      expect(errorOf({ ...base, JWT_ACCESS_TTL_SECONDS: '86400' }).problems[0]).toMatch(
        /^JWT_ACCESS_TTL_SECONDS/,
      );
      expect(errorOf({ ...base, REFRESH_TOKEN_TTL_DAYS: '90' }).problems[0]).toMatch(
        /^REFRESH_TOKEN_TTL_DAYS/,
      );
    });
  });

  describe('B10 cron secret', () => {
    it('is optional outside production, required in production, at least 32 characters', () => {
      expect(loadConfig(base).CRON_SECRET).toBeUndefined();
      const { CRON_SECRET: _omit, ...withoutSecret } = prod;
      expect(errorOf(withoutSecret).problems).toContain('CRON_SECRET: is required in production');
      const error = errorOf({ ...base, CRON_SECRET: 'short-cron-secret' });
      expect(error.problems).toContain('CRON_SECRET: must have at least 32 characters');
      expect(error.message).not.toContain('short-cron-secret');
    });
  });
  describe('B11 email', () => {
    it('defaults: log provider, attendance + password reset emails, auto dispatch off in tests', () => {
      const config = loadConfig(base);
      expect(config.MAIL_PROVIDER).toBe('log');
      // B13: debt reminders (sent by hand only) are on by default too.
      expect(config.EMAIL_ENABLED_TEMPLATES).toEqual([
        'ATTENDANCE_CONFIRMATION',
        'PASSWORD_RESET',
        'PAYMENT_OVERDUE',
        // B17: proof of the accepted legal documents
        'LEGAL_ACCEPTANCE',
        // B18: new version of the privacy policy, once per guardian
        'LEGAL_PRIVACY_UPDATE',
        // B19: students about to be anonymized, to the SYSTEM_ADMIN
        'RETENTION_NOTICE',
      ]);
      expect(config.MAIL_AUTO_DISPATCH).toBe(true);
      expect(loadConfig({ ...base, NODE_ENV: 'test' }).MAIL_AUTO_DISPATCH).toBe(false);
      expect(
        loadConfig({ ...base, NODE_ENV: 'test', MAIL_AUTO_DISPATCH: 'true' }).MAIL_AUTO_DISPATCH,
      ).toBe(true);
    });

    it('EMAIL_ENABLED_TEMPLATES: list, NONE, only templates with a renderer', () => {
      expect(
        loadConfig({
          ...base,
          EMAIL_ENABLED_TEMPLATES: ' PAYMENT_RECEIPT , CLASS_CANCELLED,PAYMENT_RECEIPT',
        }).EMAIL_ENABLED_TEMPLATES,
      ).toEqual(['PAYMENT_RECEIPT', 'CLASS_CANCELLED']);
      expect(
        loadConfig({ ...base, EMAIL_ENABLED_TEMPLATES: 'none' }).EMAIL_ENABLED_TEMPLATES,
      ).toEqual([]);
      expect(errorOf({ ...base, EMAIL_ENABLED_TEMPLATES: 'PAYMENT_REMINDER' }).problems[0]).toMatch(
        /^EMAIL_ENABLED_TEMPLATES/,
      );
    });

    it('MAIL_FROM accepts an address or "Name <address>" (B1 .env format)', () => {
      // Without a display name the sender name is the brand name (MAIL_FROM_NAME default).
      expect(loadConfig({ ...base, MAIL_FROM: 'no-reply@example.com' })).toMatchObject({
        MAIL_FROM: 'no-reply@example.com',
        MAIL_FROM_NAME: BRAND.name,
      });
      expect(
        loadConfig({ ...base, MAIL_FROM: 'Academia Demo <no-reply@example.com>' }),
      ).toMatchObject({
        MAIL_FROM: 'no-reply@example.com',
        MAIL_FROM_NAME: 'Academia Demo',
      });
      expect(loadConfig({ ...base, MAIL_FROM: '"Academia" <a@b.pe>' }).MAIL_FROM_NAME).toBe(
        'Academia',
      );
      expect(errorOf({ ...base, MAIL_FROM: 'Academia <no-es-correo>' }).problems[0]).toMatch(
        /^MAIL_FROM/,
      );
    });

    it('resend needs a key and a sender; production needs resend; the key never leaks (B25)', () => {
      const missing = errorOf({ ...base, MAIL_PROVIDER: 'resend' }).problems;
      expect(missing).toContain('RESEND_API_KEY: is required with MAIL_PROVIDER=resend');
      expect(missing).toContain('MAIL_FROM: is required with MAIL_PROVIDER=resend');
      expect(errorOf({ ...prod, MAIL_PROVIDER: 'log' }).problems).toContain(
        'MAIL_PROVIDER: must be resend in production',
      );
      // Mailtrap is gone (decision 55)
      expect(errorOf({ ...base, MAIL_PROVIDER: 'mailtrap' }).problems[0]).toMatch(/^MAIL_PROVIDER/);
      const error = errorOf({ ...base, MAIL_PROVIDER: 'resend', RESEND_API_KEY: 'tok-xyz' });
      expect(error.problems[0]).toMatch(/^RESEND_API_KEY: must be a Resend API key/);
      expect(error.message).not.toContain('tok-xyz');
      expect(loadConfig({ ...base }).SALES_CONTACT_EMAIL).toBe('contacto@acadexy.app');
    });
  });

  describe('B17 · subscription', () => {
    it('INSTANCE_ID and LICENSE_PUBLIC_KEY are required in production', () => {
      const { INSTANCE_ID: _i, LICENSE_PUBLIC_KEY: _k, ...rest } = prod;
      expect(errorOf(rest).problems).toEqual(
        expect.arrayContaining([
          'INSTANCE_ID: is required in production',
          'LICENSE_PUBLIC_KEY: is required in production',
        ]),
      );
      expect(loadConfig(prod).INSTANCE_ID).toBe('academia-prod');
    });

    it('outside production: local instance id, sales contact defaults, formats checked', () => {
      const c = loadConfig(base);
      expect([c.INSTANCE_ID, c.LICENSE_PUBLIC_KEY]).toEqual(['local-dev', undefined]);
      expect([c.SALES_CONTACT_WHATSAPP, c.SALES_CONTACT_EMAIL]).toEqual([
        '51916501927',
        'contacto@acadexy.app',
      ]);
      const bad = errorOf({
        ...base,
        INSTANCE_ID: 'Academia X',
        LICENSE_PUBLIC_KEY: 'short',
        SALES_CONTACT_WHATSAPP: '+51 916',
      }).problems;
      expect(bad).toEqual([
        'INSTANCE_ID: must look like "academia-x"',
        'LICENSE_PUBLIC_KEY: must be 32 bytes in base64url (43 characters)',
        'SALES_CONTACT_WHATSAPP: must be digits only, with country code',
      ]);
    });
  });
});
