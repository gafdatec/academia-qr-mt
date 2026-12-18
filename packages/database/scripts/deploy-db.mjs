// B14 · Database step of every production deploy (Railway pre-deploy command of `api`):
//   1. `prisma migrate deploy` with DIRECT_URL (the database owner, e.g. Railway's `postgres`)
//   2. prisma/deploy/roles.sql: runtime role `alq_app` (password = APP_DB_PASSWORD), grants
//   3. dedicated installation: the provisional academy slug becomes INSTANCE_ID (B40)
//   4. first SYSTEM_ADMIN when SEED_ADMIN_EMAIL + SEED_ADMIN_PASSWORD are set (never demo data,
//      never overwrites an existing admin; remove SEED_ADMIN_PASSWORD after the first deploy)
// Any failure exits with code 1, which stops the deployment (the running version stays up).
// Secrets are passed as bound parameters or child env vars; nothing secret is printed.
//
// Usage (from packages/database or the api image's /opt/db): node scripts/deploy-db.mjs
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { reservePoolAcademy, setDeploymentSlug } from './deployment-slug.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'package.json'));
const env = process.env;
const production = env.NODE_ENV === 'production';

function fail(message) {
  console.error(`deploy-db: FAILED - ${message}`);
  process.exit(1);
}

function bin(pkg, file) {
  return join(dirname(require.resolve(`${pkg}/package.json`)), file);
}

function run(label, args, extraEnv = {}) {
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    env: { ...env, ...extraEnv },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  process.stdout.write(output);
  if (result.status !== 0) fail(`${label} exited with ${result.status ?? result.signal}`);
  return output;
}

if (!env.DIRECT_URL) fail('DIRECT_URL (database owner connection) is not set');

// 1 · migrations. Prisma can exit 0 on engine errors, so the success text is required too.
const migrate = run('prisma migrate deploy', [
  bin('prisma', 'build/index.js'),
  'migrate',
  'deploy',
]);
if (!/successfully applied|No pending migrations/.test(migrate)) {
  fail('prisma migrate deploy did not report success');
}

// 2 · runtime role
const appPassword = env.APP_DB_PASSWORD ?? '';
if (appPassword) {
  if (appPassword.length < 24 || !/^[A-Za-z0-9_-]+$/.test(appPassword)) {
    fail('APP_DB_PASSWORD must have >= 24 characters from [A-Za-z0-9_-] (it goes into a URL)');
  }
  const opsPassword = env.OPS_DB_PASSWORD ?? '';
  if (opsPassword && (opsPassword.length < 24 || !/^[A-Za-z0-9_-]+$/.test(opsPassword))) {
    fail('OPS_DB_PASSWORD must have >= 24 characters from [A-Za-z0-9_-] (it goes into a URL)');
  }
  const sql = await readFile(join(root, 'prisma/deploy/roles.sql'), 'utf8');
  const client = new pg.Client({ connectionString: env.DIRECT_URL });
  try {
    await client.connect();
    await client.query('BEGIN');
    await client.query(`SELECT set_config('alq.app_password', $1, true)`, [appPassword]);
    // B39: alq_ops (BYPASSRLS) gets LOGIN only when OPS_DB_PASSWORD is set.
    await client.query(`SELECT set_config('alq.ops_password', $1, true)`, [opsPassword]);
    await client.query(sql);
    await client.query('COMMIT');
    console.log(
      `deploy-db: role alq_app ready (grants refreshed); alq_ops ${opsPassword ? 'with' : 'without'} login`,
    );
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    // pg errors never contain the bound parameter; print the message only.
    fail(`roles.sql: ${error instanceof Error ? error.message : 'unknown error'}`);
  } finally {
    await client.end().catch(() => undefined);
  }
} else if (production) {
  fail('APP_DB_PASSWORD is required in production (runtime role alq_app)');
} else {
  console.log('deploy-db: APP_DB_PASSWORD not set, runtime role skipped (development)');
}

// 3 · B40: academy slug of a dedicated installation (deployment-slug.mjs)
if (env.INSTANCE_ID && env.TENANCY_MODE !== 'pool') {
  const client = new pg.Client({ connectionString: env.DIRECT_URL });
  try {
    await client.connect();
    const result = await setDeploymentSlug(client, env.INSTANCE_ID);
    console.log(`deploy-db: academy slug ${result} (INSTANCE_ID)`);
  } catch (error) {
    fail(`academy slug: ${error instanceof Error ? error.message : 'unknown error'}`);
  } finally {
    await client.end().catch(() => undefined);
  }
}

// 3b · B42: a new pool has no academy of its own (deployment-slug.mjs)
if (env.TENANCY_MODE === 'pool') {
  if (env.SEED_ADMIN_EMAIL || env.SEED_ADMIN_PASSWORD) {
    fail('SEED_ADMIN_* is only for a dedicated installation (TENANCY_MODE=pool)');
  }
  const client = new pg.Client({ connectionString: env.DIRECT_URL });
  try {
    await client.connect();
    console.log(`deploy-db: internal academy of the pool ${await reservePoolAcademy(client)}`);
  } catch (error) {
    fail(`internal academy: ${error instanceof Error ? error.message : 'unknown error'}`);
  } finally {
    await client.end().catch(() => undefined);
  }
}

// 4 · first system admin (idempotent: "already present" when it exists)
if (env.SEED_ADMIN_EMAIL && env.SEED_ADMIN_PASSWORD) {
  run('seed (system admin)', [bin('tsx', 'dist/cli.mjs'), 'prisma/seed.ts'], {
    SEED_DEMO: 'false',
  });
} else {
  console.log('deploy-db: SEED_ADMIN_* not set, system admin step skipped');
}
console.log('deploy-db: OK');
