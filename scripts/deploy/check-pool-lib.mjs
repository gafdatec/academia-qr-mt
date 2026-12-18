// B42 · pure rules of check-pool.mjs (docs/deploy/pool.md): variables of the pool services and
// answers of its public hosts. Results name KEYS only: a value is NEVER copied into a result.
import { CRON_SERVICES, fail, mailDomain, parseMailFrom, pass, warn } from './check-lib.mjs';
import { API_REQUIRED_KEYS, backupRules, cronRules, webRules } from './check-vars.mjs';

export const POOL_SERVICES = ['api', 'web', ...CRON_SERVICES, 'db-backup'];
/** Keys of the API of a pool (INSTANCE_ID only names the deployment). */
export const POOL_REQUIRED_KEYS = [
  ...API_REQUIRED_KEYS,
  'TENANCY_MODE',
  'TRIAL_SIGNUP_TOKEN',
  'PROVISIONING_PUBLIC_KEY',
];
const PRE_DEPLOY = ['DIRECT_URL', 'APP_DB_PASSWORD'];
/** Railway does not return sealed values: not seeing them is a warning. */
const MAY_BE_SEALED = new Set(['QR_SIGNING_PRIVATE_KEY', 'RESEND_API_KEY', 'TRIAL_SIGNUP_TOKEN']);
/** Version of the terms that describes the shared system: before it a pool opens to nobody. */
export const POOL_TERMS_VERSION = [1, 2];

const KEY_32 = /^[A-Za-z0-9_-]{43}$/;
const has = (vars, key) => typeof vars?.[key] === 'string' && vars[key] !== '';

function apiRules(domain, api) {
  const out = [];
  const v = (k) => api?.[k] ?? '';
  const rule = (ok, label, hint) => out.push(ok ? pass(label) : fail(label, hint));
  for (const key of [...POOL_REQUIRED_KEYS, ...PRE_DEPLOY]) {
    if (has(api, key)) continue;
    out.push(
      MAY_BE_SEALED.has(key)
        ? warn(`api: ${key} presente`, 'no aparece: falta o está sellada (revísala en el panel)')
        : fail(`api: ${key} presente`),
    );
  }
  rule(v('NODE_ENV') === 'production', 'api: NODE_ENV=production');
  rule(v('PORT') === '4000', 'api: PORT=4000');
  rule(v('TENANCY_MODE') === 'pool', 'api: TENANCY_MODE=pool');
  rule(v('APP_URL') === `https://${domain}`, `api: APP_URL = https://${domain}`, 'sin subdominio');
  rule(v('CLIENT_IP_HEADER') === 'x-real-ip', 'api: CLIENT_IP_HEADER=x-real-ip');
  rule(
    v('DATABASE_URL').startsWith('postgresql://alq_app:'),
    'api: DATABASE_URL usa el rol alq_app',
    'con otro rol las reglas por academia no se aplican',
  );
  rule(v('REDIS_URL').includes('.railway.internal'), 'api: REDIS_URL por la red privada');
  rule(v('JWT_ACCESS_SECRET').length >= 48, 'api: JWT_ACCESS_SECRET de 48+ caracteres');
  rule(v('CRON_SECRET').length >= 32, 'api: CRON_SECRET de 32+ caracteres');
  rule(v('STORAGE_DRIVER') === 's3', 'api: STORAGE_DRIVER=s3');
  rule(v('MAIL_PROVIDER') === 'resend', 'api: MAIL_PROVIDER=resend');
  rule(
    parseMailFrom(v('MAIL_FROM'))?.domain === mailDomain(domain),
    `api: MAIL_FROM en ${mailDomain(domain)}`,
    'cada academia envía desde <subdominio>@ ese dominio',
  );
  for (const key of ['QR_SIGNING_PRIVATE_KEY', 'PROVISIONING_PUBLIC_KEY', 'LICENSE_PUBLIC_KEY'])
    if (has(api, key)) rule(KEY_32.test(v(key)), `api: ${key} de 43 caracteres`);
  if (has(api, 'TRIAL_SIGNUP_TOKEN'))
    rule(v('TRIAL_SIGNUP_TOKEN').length >= 32, 'api: TRIAL_SIGNUP_TOKEN de 32+ caracteres');
  const never = {
    LICENSE_TOKEN: 'solo en una instalación dedicada',
    LICENSE_DELIVERY_TOKEN: 'solo en una instalación dedicada',
    DEPLOYMENT_ACADEMY_SLUG: 'solo en una instalación dedicada',
    SEED_ADMIN_EMAIL: 'el administrador de cada academia lo crea el registro o el Panel',
    SEED_ADMIN_PASSWORD: 'el administrador de cada academia lo crea el registro o el Panel',
    OPS_DATABASE_URL: 'la API nunca tiene la credencial que ve todas las academias',
    OPS_DB_PASSWORD: 'solo mientras se traslada una academia; bórrala al terminar',
  };
  for (const [key, why] of Object.entries(never))
    if (has(api, key)) out.push(fail(`api: sin ${key}`, why));
  for (const key of ['SWAGGER_ENABLED', 'SEED_DEMO'])
    if (['true', '1'].includes(v(key))) out.push(fail(`api: ${key} apagado`));
  if (has(api, 'MAIL_REPLY_TO') || has(api, 'MAIL_FROM_NAME'))
    out.push(warn('api: sin MAIL_REPLY_TO ni MAIL_FROM_NAME', 'un pool no las usa'));
  return out;
}

/** `services` = { api, web, 'cron-billing', …, 'db-backup' }; a missing service is a failure. */
export function checkPoolVariables(domain, services) {
  const out = [];
  const present = (name) => services[name] !== undefined && services[name] !== null;
  for (const name of POOL_SERVICES)
    if (!present(name))
      out.push(fail(`servicio ${name} existe`, 'no se pudieron leer sus variables'));
  if (present('api')) out.push(...apiRules(domain, services.api));
  if (present('web')) {
    out.push(...webRules(services.web));
    const ok = services.web.NEXT_PUBLIC_POOL_BASE_HOST === domain;
    const label = `web: NEXT_PUBLIC_POOL_BASE_HOST = ${domain}`;
    out.push(ok ? pass(label) : fail(label, 'es un build arg: sin ella la web es de una dedicada'));
  }
  for (const name of CRON_SERVICES)
    if (present(name))
      out.push(...cronRules(name, services[name], services.api?.CRON_SECRET ?? ''));
  if (present('db-backup')) out.push(...backupRules(services['db-backup']));
  return out;
}

/** `GET /legal` of any academy → the terms in force must describe the shared system. */
export function checkPoolTerms(list) {
  const label = 'términos 1.2 o posteriores vigentes (sistema compartido)';
  const version = Array.isArray(list)
    ? list.find((d) => d?.documentId === 'terms')?.version
    : undefined;
  const [major = 0, minor = 0] = String(version ?? '')
    .split('.')
    .map(Number);
  const [needMajor, needMinor] = POOL_TERMS_VERSION;
  const ok = major > needMajor || (major === needMajor && minor >= needMinor);
  return ok
    ? pass(label)
    : fail(
        label,
        `vigente: ${version ?? 'ninguno'}. No abras el registro: la versión anterior promete una instalación propia`,
      );
}

/** The two doors of the service host: closed without credentials, and configured (not 503). */
export function checkServiceDoor(label, status) {
  if (status === 401) return pass(`${label} exige credencial (401)`);
  return fail(
    `${label} exige credencial (401)`,
    status === 503 ? 'responde 503: falta su variable en api' : `HTTP ${status}`,
  );
}
