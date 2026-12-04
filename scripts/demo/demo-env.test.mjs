// B34 · demo:dev environment rules.   node --test scripts/demo/demo-env.test.mjs
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { demoApiEnv, demoDatabaseUrl } from './demo-env-lib.mjs';

const DEV = 'postgresql://academia:pw@localhost:5433/academia_qr';

describe('demo:dev environment', () => {
  test('derives <dev database>_demo from DIRECT_URL', () => {
    assert.equal(
      demoDatabaseUrl({ DIRECT_URL: DEV }),
      'postgresql://academia:pw@localhost:5433/academia_qr_demo',
    );
  });
  test('DEMO_DATABASE_URL wins', () => {
    const url = 'postgresql://academia:pw@127.0.0.1:5433/otra_demo';
    assert.equal(demoDatabaseUrl({ DIRECT_URL: DEV, DEMO_DATABASE_URL: url }), url);
  });
  test('isolates Redis keys, photos and e-mail', () => {
    const env = demoApiEnv({ DIRECT_URL: DEV });
    assert.equal(env.DATABASE_URL.endsWith('/academia_qr_demo'), true);
    assert.equal(env.DIRECT_URL, env.DATABASE_URL);
    assert.equal(env.REDIS_KEY_PREFIX, 'alqdemo:');
    assert.equal(env.STORAGE_LOCAL_DIR, '.storage-demo');
    assert.equal(env.MAIL_PROVIDER, 'log');
    assert.equal(env.LICENSE_DELIVERY_TOKEN, '');
  });
  test('refuses remote hosts, other names and production', () => {
    assert.throws(
      () => demoApiEnv({ DEMO_DATABASE_URL: 'postgresql://u:p@db.railway.internal:5432/x_demo' }),
      /not local/,
    );
    assert.throws(
      () => demoApiEnv({ DEMO_DATABASE_URL: 'postgresql://u:p@localhost:5433/academia_qr' }),
      /_demo/,
    );
    assert.throws(() => demoApiEnv({ DIRECT_URL: DEV }, { NODE_ENV: 'production' }), /production/);
    assert.throws(() => demoApiEnv({}), /DIRECT_URL/);
  });
});
