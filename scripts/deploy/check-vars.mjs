// B26 · rules for the Railway variables of one installation (docs/deploy/railway.md §3).
// Input: { service: { KEY: value } } as read with `railway variable list --service X --json`.
// Output: PASS/WARN/FAIL results that name KEYS only. A value is NEVER copied into a result.
import { createHash } from 'node:crypto';
import {
  API_INTERNAL_URL,
  academyHost,
  CRON_SERVICES,
  fail,
  mailDomain,
  parseMailFrom,
  pass,
  warn,
} from './check-lib.mjs';

/** Keys the API reads in production (must exist in env.schema.ts; see install-check.spec.ts). */
export const API_REQUIRED_KEYS = [
  'NODE_ENV',
  'PORT',
  'APP_URL',
  'CLIENT_IP_HEADER',
  'DATABASE_URL',
  'DATABASE_POOL_MAX',
  'REDIS_URL',
  'JWT_ACCESS_SECRET',
  'CRON_SECRET',
  'QR_SIGNING_PRIVATE_KEY',
  'STORAGE_DRIVER',
  'S3_ENDPOINT',
  'S3_BUCKET',
  'S3_REGION',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'MAIL_PROVIDER',
  'RESEND_API_KEY',
  'MAIL_FROM',
  'INSTANCE_ID',
  'LICENSE_PUBLIC_KEY',
];
/** Read only by the pre-deploy (packages/database/scripts/deploy-db.mjs), not by the API schema. */
export const PRE_DEPLOY_KEYS = ['DIRECT_URL', 'APP_DB_PASSWORD', 'SEED_ADMIN_EMAIL'];
/** Railway does not return sealed values to the CLI: their absence is a warning, not a failure. */
const MAY_BE_SEALED = new Set(['QR_SIGNING_PRIVATE_KEY', 'RESEND_API_KEY', 'LICENSE_TOKEN']);

const digest = (v) => createHash('sha256').update(String(v)).digest('hex');
const has = (vars, key) => typeof vars?.[key] === 'string' && vars[key] !== '';

function expect(out, ok, label, hint) {
  out.push(ok ? pass(label) : fail(label, hint));
}

function apiRules(id, domain, api, opts) {
  const out = [];
  for (const key of [...API_REQUIRED_KEYS, ...PRE_DEPLOY_KEYS]) {
    if (has(api, key)) continue;
    out.push(
      MAY_BE_SEALED.has(key)
        ? warn(
            `api: ${key} presente`,
            'no aparece: falta o es una variable sellada (revísala en el panel)',
          )
        : fail(`api: ${key} presente`),
    );
  }
  const v = (k) => api?.[k] ?? '';
  expect(out, v('NODE_ENV') === 'production', 'api: NODE_ENV=production');
  expect(out, v('PORT') === '4000', 'api: PORT=4000');
  expect(
    out,
    v('APP_URL').replace(/\/$/, '') === `https://${academyHost(id, domain)}`,
    `api: APP_URL = https://${academyHost(id, domain)}`,
  );
  expect(
    out,
    v('INSTANCE_ID') === id,
    `api: INSTANCE_ID = ${id}`,
    'la licencia y el remitente usan este id',
  );
  expect(out, v('CLIENT_IP_HEADER') === 'x-real-ip', 'api: CLIENT_IP_HEADER=x-real-ip');
  expect(
    out,
    v('DATABASE_URL').startsWith('postgresql://alq_app:'),
    'api: DATABASE_URL usa el rol alq_app',
    'nunca el usuario postgres',
  );
  expect(out, v('REDIS_URL').includes('.railway.internal'), 'api: REDIS_URL por la red privada');
  expect(out, v('JWT_ACCESS_SECRET').length >= 48, 'api: JWT_ACCESS_SECRET de 48+ caracteres');
  expect(out, v('CRON_SECRET').length >= 32, 'api: CRON_SECRET de 32+ caracteres');
  expect(out, v('STORAGE_DRIVER') === 's3', 'api: STORAGE_DRIVER=s3');
  expect(out, v('MAIL_PROVIDER') === 'resend', 'api: MAIL_PROVIDER=resend');
  if (has(api, 'RESEND_API_KEY'))
    expect(out, /^re_\S{16,}$/.test(v('RESEND_API_KEY')), 'api: RESEND_API_KEY con formato re_…');
  if (has(api, 'QR_SIGNING_PRIVATE_KEY'))
    expect(
      out,
      /^[A-Za-z0-9_-]{43}$/.test(v('QR_SIGNING_PRIVATE_KEY')),
      'api: QR_SIGNING_PRIVATE_KEY de 43 caracteres',
    );
  expect(
    out,
    /^[A-Za-z0-9_-]{43}$/.test(v('LICENSE_PUBLIC_KEY')),
    'api: LICENSE_PUBLIC_KEY de 43 caracteres',
  );
  const from = parseMailFrom(v('MAIL_FROM'));
  expect(
    out,
    from !== null && from.local === id && from.domain === mailDomain(domain) && from.name !== '',
    `api: MAIL_FROM = "Nombre de la academia <${id}@${mailDomain(domain)}>"`,
  );
  if (!has(api, 'MAIL_REPLY_TO'))
    out.push(
      warn(
        'api: MAIL_REPLY_TO (correo real de la academia)',
        'sin ella el pie dice "no respondas"',
      ),
    );
  if (has(api, 'SEED_ADMIN_PASSWORD')) {
    const label = 'api: SEED_ADMIN_PASSWORD borrada tras el primer ingreso';
    out.push(
      opts.afterLogin ? fail(label) : warn(label, 'bórrala apenas el admin cambie su contraseña'),
    );
  }
  if (has(api, 'CRON_SECRET_PREVIOUS'))
    out.push(warn('api: sin CRON_SECRET_PREVIOUS', 'solo existe durante una rotación (§8)'));
  if (['true', '1'].includes(v('SWAGGER_ENABLED')))
    out.push(fail('api: SWAGGER_ENABLED apagado en producción'));
  if (['true', '1'].includes(v('SEED_DEMO')))
    out.push(fail('api: SEED_DEMO apagado', 'una academia real nunca lleva datos demo'));
  if (has(api, 'EMAIL_ENABLED_TEMPLATES')) {
    const list = v('EMAIL_ENABLED_TEMPLATES');
    const missing = ['LEGAL_ACCEPTANCE', 'RETENTION_NOTICE'].filter((t) => !list.includes(t));
    if (missing.length)
      out.push(
        warn(
          'api: EMAIL_ENABLED_TEMPLATES completo',
          `faltan ${missing.join(', ')} (o borra la variable)`,
        ),
      );
  }
  if (Object.keys(api ?? {}).some((k) => k.startsWith('MAILTRAP_')))
    out.push(warn('api: sin variables MAILTRAP_*', 'restos de Alianza Lima: bórralas'));
  return out;
}

export function webRules(web) {
  const out = [];
  expect(
    out,
    web?.API_INTERNAL_URL === API_INTERNAL_URL,
    `web: API_INTERNAL_URL = ${API_INTERNAL_URL}`,
  );
  expect(
    out,
    /^https:\/\/[^/]+$/.test(web?.PHOTO_STORAGE_ORIGIN ?? ''),
    'web: PHOTO_STORAGE_ORIGIN = https://<bucket>.<host>',
    'sin barra final; es un build arg',
  );
  return out;
}

export function cronRules(name, vars, apiSecret) {
  const out = [];
  expect(out, vars?.API_INTERNAL_URL === API_INTERNAL_URL, `${name}: API_INTERNAL_URL`);
  const same =
    has(vars, 'CRON_SECRET') && apiSecret !== '' && digest(vars.CRON_SECRET) === digest(apiSecret);
  expect(
    out,
    same,
    `${name}: CRON_SECRET igual al de api`,
    'usa la variable compartida CRON_SECRET en los dos',
  );
  return out;
}

export function backupRules(vars) {
  const out = [];
  for (const key of [
    'DIRECT_URL',
    'BACKUP_S3_ENDPOINT',
    'BACKUP_S3_BUCKET',
    'BACKUP_S3_ACCESS_KEY_ID',
    'BACKUP_S3_SECRET_ACCESS_KEY',
  ]) {
    expect(out, has(vars, key), `db-backup: ${key} presente`);
  }
  if (has(vars, 'S3_ACCESS_KEY_ID'))
    out.push(
      fail(
        'db-backup: sin credenciales del bucket de fotos',
        'solo las del bucket db-backups (§10)',
      ),
    );
  return out;
}

/** `services` = { api, web, 'cron-billing', …, 'db-backup' }; a missing service is a failure. */
export function checkVariables(id, domain, services, opts = {}) {
  const out = [];
  const present = (name) => services[name] !== undefined && services[name] !== null;
  for (const name of ['api', 'web', ...CRON_SERVICES, 'db-backup']) {
    if (!present(name))
      out.push(fail(`servicio ${name} existe`, 'no se pudieron leer sus variables'));
  }
  if (present('api')) out.push(...apiRules(id, domain, services.api, opts));
  if (present('web')) out.push(...webRules(services.web));
  for (const name of CRON_SERVICES) {
    if (present(name))
      out.push(...cronRules(name, services[name], services.api?.CRON_SECRET ?? ''));
  }
  if (present('db-backup')) out.push(...backupRules(services['db-backup']));
  return out;
}

/** `railway variable list --json` prints an object; older CLIs print [{ name, value }]. */
export function normalizeVariables(json) {
  if (Array.isArray(json)) {
    return Object.fromEntries(json.map((e) => [e.name ?? e.key, String(e.value ?? '')]));
  }
  if (json && typeof json === 'object') {
    return Object.fromEntries(Object.entries(json).map(([k, val]) => [k, String(val ?? '')]));
  }
  return null;
}
