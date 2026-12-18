#!/usr/bin/env node
// B42 · checks of the pool on Railway (docs/deploy/pool.md).
//   node scripts/deploy/check-pool.mjs vars   [--from-dir <dir>]
//   node scripts/deploy/check-pool.mjs verify [--academy <subdominio>]
// Common: --domain <acadexy.app>. Exit 0 = no FAIL (WARN allowed), 1 = some FAIL, 2 = usage.
// Read-only: it never changes Railway, DNS or the pool, and never prints a secret value.
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import {
  certificateDays,
  checkCronGate,
  checkEdge,
  checkPhotoOrigin,
  checkReadiness,
  checkSecurityHeaders,
  DEFAULT_DOMAIN,
  fail,
  formatResult,
  pass,
  summarize,
  warn,
} from './check-lib.mjs';
import { certificate, dns, dnsWorks, request } from './check-net.mjs';
import {
  checkPoolTerms,
  checkPoolVariables,
  checkServiceDoor,
  POOL_SERVICES,
} from './check-pool-lib.mjs';
import { readService } from './railway-vars.mjs';

async function vars(domain, opts) {
  const services = {};
  for (const name of POOL_SERVICES) services[name] = await readService(name, opts);
  if (Object.values(services).every((v) => v === null)) {
    return [
      fail(
        'variables de Railway leídas',
        'ejecuta "railway link" (workspace Acadexy, proyecto acadexy-pool, production) y reintenta',
      ),
    ];
  }
  return checkPoolVariables(domain, services);
}

/** A name nobody has: only the wildcard can answer it. */
const unknownHost = (domain) => `no-existe-${randomBytes(4).toString('hex')}.${domain}`;

async function hosts(domain) {
  const out = [];
  const host = unknownHost(domain);
  if (!(await dnsWorks())) out.push(warn('DNS consultado', 'no se pudo consultar el DNS público'));
  else {
    const cname = await dns('CNAME', host);
    const railway = cname?.some((t) => t.endsWith('.railway.app'));
    out.push(
      railway
        ? pass(`comodín *.${domain} → Railway`)
        : fail(`comodín *.${domain} → Railway`, 'crea el CNAME "*" en Cloudflare (nube gris)'),
    );
    const apex = await request(`https://${domain}/`);
    out.push(
      apex.headers.get('cf-ray')
        ? pass(`el sitio https://${domain} sigue en Cloudflare`)
        : fail(`el sitio https://${domain} sigue en Cloudflare`, apex.error ?? 'sin cf-ray'),
    );
  }
  const cert = await certificate(host);
  const days = cert.validTo ? certificateDays(cert.validTo) : null;
  if (!cert.authorized) out.push(fail('certificado del comodín válido', cert.error ?? ''));
  else if (days !== null && days < 14)
    out.push(warn('certificado del comodín válido', `vence en ${days} días`));
  else out.push(pass(`certificado del comodín válido (${days ?? '?'} días)`));
  return out;
}

async function verify(domain, opts) {
  const out = await hosts(domain);
  const app = `https://app.${domain}`;
  const health = await request(`${app}/healthz`);
  if (!health.ok) return [...out, fail(`web responde en ${app}`, health.error)];
  out.push(health.status === 200 ? pass('web: /healthz ok') : fail('web: /healthz ok'));
  out.push(checkEdge(health.headers));

  // No academy: the API says 404 and never shows another one.
  const nobody = `https://${unknownHost(domain)}`;
  const brand = await request(`${nobody}/api/v1/academy/brand`);
  out.push(
    brand.status === 404
      ? pass('un subdominio sin academia responde 404')
      : fail('un subdominio sin academia responde 404', `HTTP ${brand.status}`),
  );
  const forged = await request(`${nobody}/api/v1/academy/brand`, {
    headers: { 'x-academy': opts.academy ?? 'academia' },
  });
  out.push(
    forged.status === 404
      ? pass('la cabecera X-Academy del visitante se ignora')
      : fail('la cabecera X-Academy del visitante se ignora', `HTTP ${forged.status}`),
  );

  // Doors of the service host.
  const trial = await request(`${app}/api/v1/trial-signups`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  out.push(checkServiceDoor('registro de pruebas', trial.status));
  const panel = await request(`${app}/api/v1/provisioning/academies`);
  out.push(checkServiceDoor('API del Panel', panel.status));
  const students = await request(`${app}/api/v1/students`);
  out.push(
    students.status === 404
      ? pass(`app.${domain} no sirve rutas de academias`)
      : fail(`app.${domain} no sirve rutas de academias`, `HTTP ${students.status}`),
  );

  if (!opts.academy) {
    out.push(
      warn(
        'una academia revisada',
        'repite con --academy <subdominio> cuando exista la primera (antes de abrir el registro)',
      ),
    );
    return out;
  }
  return [...out, ...(await academy(`https://${opts.academy}.${domain}`))];
}

/** One academy as a visitor sees it. */
async function academy(base) {
  const out = [];
  const login = await request(`${base}/ingresar`);
  out.push(
    login.status === 200
      ? pass('pantalla de ingreso')
      : fail('pantalla de ingreso', `HTTP ${login.status}`),
  );
  out.push(...checkSecurityHeaders(login.headers), checkPhotoOrigin(login.headers));
  const ready = await request(`${base}/api/v1/health/ready`);
  out.push(checkReadiness(ready.status, ready.json));
  out.push(checkPoolTerms((await request(`${base}/api/v1/legal`)).json));
  const inside = await request(`${base}/api/v1/provisioning/academies`);
  out.push(
    [401, 404].includes(inside.status)
      ? pass('la API del Panel está cerrada en el subdominio de una academia')
      : fail(
          'la API del Panel está cerrada en el subdominio de una academia',
          `HTTP ${inside.status}`,
        ),
  );
  const cron = await request(`${base}/api/v1/cron/maintenance`, { method: 'POST' });
  out.push(checkCronGate(cron.status));
  const docs = await request(`${base}/api/docs`);
  out.push(docs.status === 404 ? pass('Swagger apagado') : fail('Swagger apagado'));
  return out;
}

const COMMANDS = { vars, verify };
let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      domain: { type: 'string', default: DEFAULT_DOMAIN },
      'from-dir': { type: 'string' },
      academy: { type: 'string' },
    },
  });
} catch (error) {
  process.stderr.write(`error: ${error.message}\n`);
  process.exit(2);
}
const { values, positionals } = parsed;
const command = Object.hasOwn(COMMANDS, positionals[0] ?? '') ? positionals[0] : null;
if (!command || positionals.length !== 1) {
  process.stderr.write('uso: node scripts/deploy/check-pool.mjs <vars|verify> [opciones]\n');
  process.exit(2);
}
const results = await COMMANDS[command](values.domain, values);
process.stdout.write(`\nAcadexy · pool · ${command} · ${values.domain}\n\n`);
for (const r of results) process.stdout.write(`${formatResult(r)}\n`);
const s = summarize(results);
process.stdout.write(
  `\npass: ${s.pass}  warn: ${s.warn}  fail: ${s.fail}\nRESULT: ${s.ok ? 'PASS' : 'FAIL'}\n`,
);
process.exit(s.ok ? 0 : 1);
