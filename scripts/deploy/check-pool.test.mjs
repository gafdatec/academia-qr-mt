// B42 · rules of check-pool.mjs: node --test scripts/deploy/check-pool.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPoolTerms, checkPoolVariables, checkServiceDoor } from './check-pool-lib.mjs';

const CRON_SECRET = 'cron-secret-0123456789abcdefghijklmnop';
const API_INTERNAL_URL = 'http://api.railway.internal:4000';
const cron = { API_INTERNAL_URL, CRON_SECRET };
const good = () => ({
  api: {
    NODE_ENV: 'production',
    PORT: '4000',
    APP_URL: 'https://acadexy.app',
    TENANCY_MODE: 'pool',
    CLIENT_IP_HEADER: 'x-real-ip',
    DATABASE_URL: 'postgresql://alq_app:pw@postgres.railway.internal:5432/railway',
    DATABASE_POOL_MAX: '10',
    DIRECT_URL: 'postgresql://postgres:pw@postgres.railway.internal:5432/railway',
    APP_DB_PASSWORD: 'app-password-0123456789abcdef',
    REDIS_URL: 'redis://default:pw@redis.railway.internal:6379',
    JWT_ACCESS_SECRET: 'j'.repeat(64),
    CRON_SECRET,
    QR_SIGNING_PRIVATE_KEY: 'q'.repeat(43),
    STORAGE_DRIVER: 's3',
    S3_ENDPOINT: 'https://s.example.com',
    S3_BUCKET: 'b',
    S3_REGION: 'auto',
    S3_ACCESS_KEY_ID: 'k',
    S3_SECRET_ACCESS_KEY: 'secret-bucket-key',
    MAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 're_test',
    MAIL_FROM: 'Acadexy <acadexy@notificaciones.acadexy.app>',
    INSTANCE_ID: 'acadexy-pool',
    LICENSE_PUBLIC_KEY: 'l'.repeat(43),
    PROVISIONING_PUBLIC_KEY: 'p'.repeat(43),
    TRIAL_SIGNUP_TOKEN: 't'.repeat(48),
  },
  web: {
    API_INTERNAL_URL,
    PHOTO_STORAGE_ORIGIN: 'https://b.s.example.com',
    NEXT_PUBLIC_POOL_BASE_HOST: 'acadexy.app',
  },
  'cron-billing': cron,
  'cron-maintenance': cron,
  'cron-reminders': cron,
  'cron-purge': cron,
  'db-backup': {
    DIRECT_URL: 'x',
    BACKUP_S3_ENDPOINT: 'x',
    BACKUP_S3_BUCKET: 'x',
    BACKUP_S3_ACCESS_KEY_ID: 'x',
    BACKUP_S3_SECRET_ACCESS_KEY: 'x',
  },
});
const failures = (services) =>
  checkPoolVariables('acadexy.app', services)
    .filter((r) => r.level === 'FAIL')
    .map((r) => r.label);

test('a complete pool has no failure and no value is printed', () => {
  const services = good();
  assert.deepEqual(failures(services), []);
  const text = JSON.stringify(checkPoolVariables('acadexy.app', services));
  for (const key of ['CRON_SECRET', 'TRIAL_SIGNUP_TOKEN', 'JWT_ACCESS_SECRET', 'DATABASE_URL'])
    assert.ok(!text.includes(services.api[key]), key);
});

test('every mistake that breaks the isolation or the brand is a failure', () => {
  const cases = {
    'api: TENANCY_MODE=pool': (s) => {
      s.api.TENANCY_MODE = 'dedicated';
    },
    'api: DATABASE_URL usa el rol alq_app': (s) => {
      s.api.DATABASE_URL = 'postgresql://postgres:pw@h/railway';
    },
    'api: sin OPS_DATABASE_URL': (s) => {
      s.api.OPS_DATABASE_URL = 'postgresql://alq_ops:pw@h/railway';
    },
    'api: sin SEED_ADMIN_PASSWORD': (s) => {
      s.api.SEED_ADMIN_PASSWORD = 'x';
    },
    'api: sin LICENSE_TOKEN': (s) => {
      s.api.LICENSE_TOKEN = 'x';
    },
    'api: APP_URL = https://acadexy.app': (s) => {
      s.api.APP_URL = 'https://app.acadexy.app';
    },
    'web: NEXT_PUBLIC_POOL_BASE_HOST = acadexy.app': (s) => {
      s.web.NEXT_PUBLIC_POOL_BASE_HOST = undefined;
    },
    'cron-purge: CRON_SECRET igual al de api': (s) => {
      s['cron-purge'] = { ...cron, CRON_SECRET: 'other' };
    },
    'servicio db-backup existe': (s) => {
      s['db-backup'] = null;
    },
  };
  for (const [label, change] of Object.entries(cases)) {
    const services = good();
    change(services);
    assert.deepEqual(failures(services), [label]);
  }
});

test('the terms before 1.2 keep the pool closed', () => {
  const level = (version) => checkPoolTerms([{ documentId: 'terms', version }]).level;
  assert.deepEqual(['1.0', '1.1', '1.2', '1.10', '2.0'].map(level), [
    'FAIL',
    'FAIL',
    'PASS',
    'PASS',
    'PASS',
  ]);
  assert.equal(checkPoolTerms(null).level, 'FAIL');
});

test('a service door must be closed and configured', () => {
  assert.equal(checkServiceDoor('x', 401).level, 'PASS');
  assert.match(checkServiceDoor('x', 503).hint, /falta su variable/);
  assert.equal(checkServiceDoor('x', 200).level, 'FAIL');
});
