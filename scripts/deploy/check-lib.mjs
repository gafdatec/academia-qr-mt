// B26 · pure rules of check-install.mjs (no network, no I/O): easy to test and to audit.
// Self-contained on purpose, like scripts/license/lib.mjs. INSTANCE_ID_RE and the API keys
// must match @alq/shared and env.schema.ts (checked by apps/api/src/infra/config/install-check.spec.ts).

export const INSTANCE_ID_RE = /^[a-z0-9][a-z0-9-]{1,62}$/;
/** Subdomains of acadexy.app that are never an academy (docs/deploy/railway.md §5). */
export const RESERVED_IDS = [
  'www',
  'demo',
  'notificaciones',
  'api',
  'app',
  'admin',
  'mail',
  'panel',
  'registro',
  'soporte',
  'ayuda',
  'status',
  'static',
  'cdn',
  'smtp',
  'ftp',
  'blog',
  'docs',
];
export const DEFAULT_DOMAIN = 'acadexy.app';
export const MAIL_SUBDOMAIN = 'notificaciones';
export const CRON_SERVICES = ['cron-billing', 'cron-maintenance', 'cron-reminders', 'cron-purge'];
export const API_INTERNAL_URL = 'http://api.railway.internal:4000';

export const pass = (label, hint) => ({ level: 'PASS', label, hint });
export const warn = (label, hint) => ({ level: 'WARN', label, hint });
export const fail = (label, hint) => ({ level: 'FAIL', label, hint });

/** Format, length, reserved names and a trailing hyphen (the subdomain would look broken). */
export function checkInstanceId(id) {
  if (typeof id !== 'string' || !INSTANCE_ID_RE.test(id)) {
    return fail(
      `INSTANCE_ID "${id ?? ''}" con formato válido`,
      'solo minúsculas, números y guiones; 2 a 63 caracteres; empieza con letra o número',
    );
  }
  if (RESERVED_IDS.includes(id)) {
    return fail(`INSTANCE_ID "${id}" no reservado`, `reservados: ${RESERVED_IDS.join(', ')}`);
  }
  if (id.endsWith('-') || id.includes('--')) {
    return fail(`INSTANCE_ID "${id}" sin guion final ni guiones dobles`);
  }
  return pass(`INSTANCE_ID "${id}" válido y no reservado`);
}

export const academyHost = (id, domain = DEFAULT_DOMAIN) => `${id}.${domain}`;
export const mailDomain = (domain = DEFAULT_DOMAIN) => `${MAIL_SUBDOMAIN}.${domain}`;

/** `Nombre <local@dominio>` or `local@dominio` → address parts (null when unreadable). */
export function parseMailFrom(value) {
  const match = /^"?([^"<>]*?)"?\s*<([^<>\s]+)>$/.exec(String(value ?? '').trim());
  const email = match ? match[2] : String(value ?? '').trim();
  const at = email.lastIndexOf('@');
  if (at < 1) return null;
  return { name: match?.[1]?.trim() || '', local: email.slice(0, at), domain: email.slice(at + 1) };
}

/** Security headers every page of `web` must carry (apps/web/next.config.ts). */
export function checkSecurityHeaders(headers) {
  const get = (name) => headers.get(name) ?? '';
  const out = [];
  const rule = (ok, label, hint) => out.push(ok ? pass(label) : fail(label, hint));
  rule(
    get('content-security-policy').includes("default-src 'self'"),
    'cabecera CSP',
    'falta o no es la de next.config.ts',
  );
  rule(get('x-frame-options').toUpperCase() === 'DENY', 'X-Frame-Options: DENY');
  rule(get('x-content-type-options') === 'nosniff', 'X-Content-Type-Options: nosniff');
  rule(get('referrer-policy') !== '', 'Referrer-Policy');
  rule(
    get('permissions-policy').includes('camera=(self)'),
    'Permissions-Policy con camera=(self)',
    'sin esto el escáner no abre la cámara',
  );
  rule(get('x-robots-tag').includes('noindex'), 'X-Robots-Tag: noindex (el sistema no se indexa)');
  rule(get('x-powered-by') === '', 'sin X-Powered-By');
  return out;
}

/** `PHOTO_STORAGE_ORIGIN` is a build arg of `web`: without it the CSP blocks every student photo. */
export function checkPhotoOrigin(headers) {
  const img = (headers.get('content-security-policy') ?? '')
    .split(';')
    .map((d) => d.trim())
    .find((d) => d.startsWith('img-src'));
  if (img && / https:\/\/\S+/.test(img)) return pass('CSP permite el bucket de fotos (img-src)');
  return fail(
    'CSP permite el bucket de fotos (img-src)',
    'falta PHOTO_STORAGE_ORIGIN en web: defínela y vuelve a construir',
  );
}

/** The academy host must reach Railway directly: Cloudflare's proxy (orange cloud) breaks the certificate. */
export function checkEdge(headers) {
  if (headers.get('cf-ray')) {
    return fail(
      'el subdominio no pasa por el proxy de Cloudflare',
      'en Cloudflare DNS cambia el registro a "Solo DNS" (nube gris)',
    );
  }
  const server = (headers.get('server') ?? '').toLowerCase();
  if (server.includes('railway')) return pass('responde el borde de Railway');
  return warn('responde el borde de Railway', `cabecera server = "${server || 'vacía'}"`);
}

/** GET /api/v1/health/ready → ok | degraded (Redis down, still ready) | down (503). */
export function checkReadiness(status, body) {
  if (status === 503)
    return fail(
      'API lista (/health/ready)',
      'la base de datos no responde: revisa Postgres y DATABASE_URL',
    );
  if (status !== 200)
    return fail(
      'API lista (/health/ready)',
      `HTTP ${status}: ¿la web llega a la API por la red privada?`,
    );
  if (body?.status === 'ok') return pass('API lista: base de datos y Redis arriba');
  if (body?.status === 'degraded')
    return warn('API lista, pero Redis no responde', 'revisa el servicio Redis y REDIS_URL');
  return fail('API lista (/health/ready)', 'respuesta inesperada');
}

/** POST /cron/* without credentials: 401 = CRON_SECRET set; 503 = it is missing. */
export function checkCronGate(status) {
  if (status === 401) return pass('los cron exigen CRON_SECRET (sin clave → 401)');
  if (status === 503)
    return fail('los cron exigen CRON_SECRET', 'CRON_SECRET no está definido en api');
  return fail('los cron exigen CRON_SECRET', `HTTP ${status} (se esperaba 401)`);
}

export function certificateDays(validTo, now = new Date()) {
  const end = new Date(validTo);
  return Number.isNaN(end.getTime())
    ? null
    : Math.floor((end.getTime() - now.getTime()) / 86_400_000);
}

export function summarize(results) {
  const count = (level) => results.filter((r) => r.level === level).length;
  return { pass: count('PASS'), warn: count('WARN'), fail: count('FAIL'), ok: count('FAIL') === 0 };
}

export function formatResult(r) {
  return `${r.level.padEnd(4)}  ${r.label}${r.hint ? ` -> ${r.hint}` : ''}`;
}
