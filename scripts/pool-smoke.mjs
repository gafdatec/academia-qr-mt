#!/usr/bin/env node
/**
 * F40 + F41 · smoke test of a real pool: production build of the web with
 * NEXT_PUBLIC_POOL_BASE_HOST in front of the built API with TENANCY_MODE=pool. It is the only
 * place where the proxy, the rewrite of /api/* and the pages per academy run together (the
 * Playwright suite covers the dedicated installation).
 *
 *   node scripts/pool-smoke.mjs            (API and packages already built: `pnpm build`)
 *
 * Needs DATABASE_URL (owner, a migrated TEST or CI database: never a real one) and REDIS_URL.
 * It leaves apps/web/.next as a pool build (rebuild for the dedicated one) and removes the
 * academies it creates.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const WEB = join(ROOT, 'apps/web');
const pg = createRequire(join(ROOT, 'packages/database/package.json'))('pg');
const WEB_PORT = 3390;
const API_PORT = 4390;
const BASE = `localhost:${WEB_PORT}`;
const APP_PASSWORD = 'test-only-alq-app-password-0123456789';
const tag = randomBytes(3).toString('hex');
const slug = `smoke-${tag}`;
const token = randomBytes(32).toString('hex');
/** PB14: the key of the Panel Acadexy. */
const panelKey = generateKeyPairSync('ed25519');

const { DATABASE_URL, REDIS_URL } = process.env;
if (!DATABASE_URL || !REDIS_URL) fail('DATABASE_URL and REDIS_URL are required');
const dbName = new URL(DATABASE_URL).pathname.slice(1);
if (!/(_test|_e2e)$/.test(dbName)) fail(`"${dbName}" is not a test database (*_test or *_e2e)`);

const children = [];
let log = '';
let failures = 0;

function fail(message) {
  console.error(`pool-smoke: ${message}`);
  process.exit(1);
}
function check(label, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : ` -> ${detail}`}`);
  if (!ok) failures += 1;
}

/** Plain HTTP to the web with any Host (fetch does not let it be changed). */
function call(host, path, { method = 'GET', headers = {}, body } = {}) {
  const data = body === undefined || Buffer.isBuffer(body) ? (body ?? null) : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: WEB_PORT,
        path,
        method,
        headers: {
          host,
          ...(data
            ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }
            : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks);
          const text = raw.toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            // a page or an image
          }
          resolve({ status: res.statusCode, headers: res.headers, raw, text, json });
        });
      },
    );
    req.on('error', reject);
    req.end(data ?? undefined);
  });
}

function start(cwd, args, env) {
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env } });
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (d) => {
      log += d;
    });
  }
  children.push(child);
}

async function until(what, fn) {
  for (let i = 0; i < 60; i++) {
    if (await fn().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${what} did not start`);
}

async function prepareRole(owner) {
  const sql = readFileSync(join(ROOT, 'packages/database/prisma/deploy/roles.sql'), 'utf8');
  await owner.query('BEGIN');
  await owner.query(`SELECT set_config('alq.app_password', $1, true)`, [APP_PASSWORD]);
  await owner.query(sql);
  await owner.query('COMMIT');
}

async function cleanUp(owner) {
  const { rows } = await owner.query(`SELECT id FROM academies WHERE slug LIKE 'smoke-%'`);
  const tables = await owner.query(
    `SELECT c.relname AS t FROM pg_class c
     JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'academy_id' AND NOT a.attisdropped
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'`,
  );
  await owner.query('BEGIN');
  await owner.query('SET LOCAL session_replication_role = replica');
  for (const { id } of rows) {
    for (const { t } of tables.rows) {
      await owner.query(`DELETE FROM public.${pg.escapeIdentifier(t)} WHERE academy_id = $1`, [id]);
    }
    await owner.query('DELETE FROM academies WHERE id = $1', [id]);
  }
  await owner.query(`DELETE FROM trial_signups WHERE slug LIKE 'smoke-%'`);
  await owner.query('COMMIT');
}

const signup = {
  submissionId: randomUUID(),
  startMode: 'TRIAL',
  plan: 'BASIC',
  profile: {
    customerType: 'PERSON',
    legalName: 'Prueba De Humo',
    documentType: 'DNI',
    documentNumber: String(10_000_000 + (randomBytes(4).readUInt32BE() % 80_000_000)),
    address: 'Av. de Prueba 123, Lima, Lima',
    email: 'humo@example.com',
    phone: '999888777',
  },
  brand: {
    academyName: 'Academia de Humo',
    shortName: 'Humo',
    initials: 'HU',
    primaryColor: '#C8102E',
    province: 'Lima',
    hasLogo: false,
  },
  access: {
    replyToEmail: 'humo@example.com',
    adminName: 'Prueba De Humo',
    adminEmail: `humo-${tag}@example.com`,
    preferredSubdomain: slug,
  },
  consents: {
    familiesInformed: true,
    under14Consent: true,
    willAcceptTerms: true,
    signupPrivacy: true,
  },
};

/** PB14 · a request signed like the panel does (`provisioningMessage` of @alq/shared). */
function panel(method, path, body, headers = {}) {
  const url = `/api/v1/provisioning/academies${path}`;
  const bytes =
    body === undefined || Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = randomBytes(16).toString('base64url');
  const hash = createHash('sha256')
    .update(bytes ?? '')
    .digest('hex');
  const message = [
    'acadexy.provisioning/1',
    `http://app.${BASE}`,
    method,
    url,
    timestamp,
    nonce,
    hash,
  ];
  return call(`app.${BASE}`, url, {
    method,
    body: bytes,
    headers: {
      'x-acadexy-timestamp': timestamp,
      'x-acadexy-nonce': nonce,
      'x-acadexy-signature': sign(
        null,
        Buffer.from(message.join('\n')),
        panelKey.privateKey,
      ).toString('base64url'),
      ...headers,
    },
  });
}

async function provisioning() {
  const id = randomUUID();
  const name = `smoke-p-${tag}`;
  const host = `${name}.${BASE}`;
  const base = '/api/v1/provisioning/academies';
  check('provisioning without signature: 401', (await call(`app.${BASE}`, base)).status === 401);
  check('provisioning on an academy host: 401 at most', (await call(host, base)).status !== 200);
  const created = await panel('POST', '', {
    academyId: id,
    slug: name,
    signupId: null,
    brand: {
      name: 'Academia del Panel',
      shortName: 'Panel',
      initials: 'PA',
      subtitle: null,
      primaryColor: '#C8102E',
      province: 'Lima',
      replyTo: 'humo@example.com',
    },
    admin: { fullName: 'Prueba De Humo', email: `humo-p-${tag}@example.com` },
    profile: signup.profile,
    state: {
      status: 'TRIAL',
      plan: null,
      studentLimit: null,
      paidUntil: null,
      addons: { whatsappApi: false, paymentGateway: false },
      emailsEnabled: true,
    },
  });
  check('panel: academy created through the proxy', created.json?.created === true, created.text);
  const page = await call(host, '/ingresar');
  check('panel: its web opens', page.text.includes('Ingresar · Panel'), String(page.status));
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), randomBytes(2000)]);
  const logo = await panel('PUT', `/${id}/logo`, png, { 'content-type': 'image/png' });
  check('panel: logo (raw bytes signed)', logo.json?.hasLogo === true, logo.text);
  const copy = await panel('GET', `/${id}/export`);
  check('panel: copy downloaded', copy.status === 200 && copy.raw[0] === 0x1f, String(copy.status));
  const marked = await panel('POST', `/${id}/deletion`);
  check('panel: marked for deletion', marked.json?.status === 'DELETING', marked.text);
  const gone = await panel('POST', `/${id}/purge`, { slug: name, copy: null });
  check('panel: deleted', gone.json?.rows > 0, gone.text);
}

async function scenario() {
  const academy = `${slug}.${BASE}`;
  const service = `app.${BASE}`;
  const auth = { authorization: `Bearer ${token}` };

  const unknown = await call(academy, '/ingresar');
  check('unknown subdomain: says so', unknown.text.includes('No encontramos esta academia'));
  check('base host reaches no API', (await call(BASE, '/api/v1/health')).status === 404);
  check('service host: only the trial routes', (await call(service, '/ingresar')).status === 404);
  check('health check with any host', (await call('healthcheck.local', '/healthz')).status === 200);
  // B42: what scripts/deploy/check-pool.mjs looks at in production.
  const forged = await call(`nadie-${tag}.${BASE}`, '/api/v1/academy/brand', {
    headers: { 'x-academy': 'academia' },
  });
  check('no academy: 404 whatever X-Academy says', forged.status === 404, String(forged.status));
  const private_ = await call(service, '/api/v1/students');
  check('service host serves no academy route', private_.status === 404, String(private_.status));

  const path = '/api/v1/trial-signups';
  const denied = await call(service, path, { method: 'POST', body: { signup } });
  check('trial without the secret: 401', denied.status === 401, denied.text);
  const opened = await call(service, path, { method: 'POST', body: { signup }, headers: auth });
  check('trial opened', opened.json?.status === 'sent', opened.text);
  // The API writes its log a moment after it answers.
  await until('the link in the log', async () => /confirmar#[A-Za-z0-9_-]{43}/.test(log));
  const link = [...log.matchAll(/confirmar#([A-Za-z0-9_-]{43})/g)].at(-1)?.[1];
  const confirmed = await call(service, `${path}/confirm`, {
    method: 'POST',
    body: { token: link },
    headers: auth,
  });
  const passwordUrl = confirmed.json?.passwordUrl ?? '';
  check(
    'academy created',
    passwordUrl.startsWith(`http://${academy}/restablecer-contrasena?token=`),
    confirmed.text,
  );

  await new Promise((r) => setTimeout(r, 5_500)); // the web remembers "not found" for 5 s
  const page = await call(academy, '/ingresar');
  check('page with its name', page.text.includes('<title>Ingresar · Humo · Asistencia</title>'));
  check('page with its color', page.text.includes('--color-brand-900:#4f010b'));
  check('pages are never shared', /no-store/.test(page.headers['cache-control'] ?? ''));
  const spoofed = await call(academy, '/api/v1/academy/brand', {
    headers: { 'x-academy': 'academia' },
  });
  check('the browser cannot choose the academy', spoofed.json?.slug === slug, spoofed.text);
  const cron = await call(academy, '/api/v1/cron/maintenance', { method: 'POST' });
  check('scheduled jobs need their secret', cron.status === 401, String(cron.status));
  const legal = await call(academy, '/api/v1/legal');
  const terms = legal.json?.find?.((d) => d.documentId === 'terms');
  check('the academy publishes its terms', Boolean(terms?.version), legal.text);
  const manifest = await call(academy, '/manifest.webmanifest');
  check('manifest of the academy', manifest.json?.short_name === 'Asistencia HU', manifest.text);
  const icon = await call(academy, manifest.json?.icons?.[0]?.src ?? '/');
  check(
    'icon drawn',
    icon.raw.subarray(1, 4).toString() === 'PNG',
    `${icon.status} ${icon.text.slice(0, 80)}`,
  );

  const reset = await call(academy, '/api/v1/auth/password/reset', {
    method: 'POST',
    headers: { origin: `http://${academy}` },
    body: {
      token: new URL(passwordUrl).searchParams.get('token'),
      newPassword: `Humo-${tag}-2026!`,
    },
  });
  check('password chosen', reset.status === 204, reset.text);
  const credentials = { username: signup.access.adminEmail, password: `Humo-${tag}-2026!` };
  const login = await call(academy, '/api/v1/auth/login', {
    method: 'POST',
    headers: { origin: `http://${academy}` },
    body: credentials,
  });
  check('first session', login.status === 200, login.text);
  const cookie = (login.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
  const me = await call(academy, '/api/v1/me', { headers: { cookie } });
  check('session of the administrator', me.json?.role === 'SYSTEM_ADMIN', me.text);
}

const build = spawnSync('pnpm', ['--filter', '@alq/web', 'build'], {
  cwd: ROOT,
  stdio: ['ignore', 'ignore', 'inherit'],
  env: {
    ...process.env,
    NODE_ENV: 'production',
    NEXT_PUBLIC_POOL_BASE_HOST: BASE,
    API_INTERNAL_URL: `http://127.0.0.1:${API_PORT}`,
  },
});
if (build.status !== 0) fail('the web did not build');
const standalone = join(WEB, '.next/standalone/apps/web');
cpSync(join(WEB, 'public'), join(standalone, 'public'), { recursive: true });
cpSync(join(WEB, '.next/static'), join(standalone, '.next/static'), { recursive: true });

const owner = new pg.Client({ connectionString: DATABASE_URL });
await owner.connect();
try {
  await prepareRole(owner);
  await cleanUp(owner);
  const appUrl = new URL(DATABASE_URL);
  appUrl.username = 'alq_app';
  appUrl.password = APP_PASSWORD;
  start(join(ROOT, 'apps/api'), ['dist/main.js'], {
    NODE_ENV: 'development', // with the log provider, the API prints the link (local only)
    LOG_LEVEL: 'debug',
    PORT: String(API_PORT),
    TENANCY_MODE: 'pool',
    APP_URL: `http://${BASE}`,
    SITE_URL: 'http://localhost:3200',
    DATABASE_URL: appUrl.toString(),
    REDIS_KEY_PREFIX: `smoke${tag}:`,
    TRIAL_SIGNUP_TOKEN: token,
    CRON_SECRET: randomBytes(32).toString('hex'),
    PROVISIONING_PUBLIC_KEY: panelKey.publicKey
      .export({ format: 'der', type: 'spki' })
      .subarray(-32)
      .toString('base64url'),
    STORAGE_LOCAL_DIR: mkdtempSync(join(tmpdir(), 'pool-smoke-')),
    MAIL_PROVIDER: 'log',
    STORAGE_DRIVER: 'local',
    JWT_ACCESS_SECRET: randomBytes(48).toString('base64url'),
    QR_SIGNING_PRIVATE_KEY: randomBytes(32).toString('base64url'),
    LICENSE_TOKEN: '',
    LICENSE_DELIVERY_TOKEN: '',
    DEPLOYMENT_ACADEMY_SLUG: '',
  });
  start(WEB, ['.next/standalone/apps/web/server.js'], {
    NODE_ENV: 'production',
    PORT: String(WEB_PORT),
    HOSTNAME: '127.0.0.1',
  });
  await until('the web', async () => (await call('x', '/healthz')).status === 200);
  await until(
    'the API',
    async () => (await fetch(`http://127.0.0.1:${API_PORT}/api/v1/health`)).ok,
  );
  await scenario();
  await provisioning();
} catch (error) {
  failures += 1;
  console.error(error);
} finally {
  for (const child of children) child.kill();
  await cleanUp(owner).catch((error) => console.error(`clean up: ${error.message}`));
  await owner.end();
}
if (failures > 0) {
  console.error(
    log
      .split('\n')
      .slice(-40)
      .join('\n')
      .replaceAll(/#[A-Za-z0-9_-]{43}/g, '#…'),
  );
  fail(`${failures} check(s) failed`);
}
console.log('pool-smoke: all checks passed');
