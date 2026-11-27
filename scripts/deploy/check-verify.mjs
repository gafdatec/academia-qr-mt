// B26 · `verify` (the installation as a visitor sees it, after the first deploy) and `mail`
// (the Resend key and one test email). Read-only; the key is read hidden and never printed.
import {
  academyHost,
  certificateDays,
  checkCronGate,
  checkEdge,
  checkPhotoOrigin,
  checkReadiness,
  checkSecurityHeaders,
  fail,
  mailDomain,
  pass,
  warn,
} from './check-lib.mjs';
import { certificate, dns, dnsWorks, readHidden, request } from './check-net.mjs';
import { dnsUnreachable, hasAny } from './check-preflight.mjs';

export async function verify(id, domain, opts) {
  const base = (opts.url ?? `https://${academyHost(id, domain)}`).replace(/\/$/, '');
  const url = new URL(base);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const out = [];
  if (!local) {
    const cname = (await dnsWorks()) ? await dns('CNAME', url.hostname) : null;
    if (cname === null) out.push(dnsUnreachable(`CNAME de ${url.hostname}`));
    else if (hasAny(cname, (t) => t.endsWith('.railway.app')))
      out.push(pass(`CNAME de ${url.hostname} → Railway`));
    else
      out.push(
        warn(
          `CNAME de ${url.hostname} → Railway`,
          cname.length ? `apunta a ${cname[0]}` : 'sin CNAME',
        ),
      );
    const cert = await certificate(url.hostname);
    const days = cert.validTo ? certificateDays(cert.validTo) : null;
    if (!cert.authorized) out.push(fail('certificado TLS válido', cert.error ?? 'no validado'));
    else if (days !== null && days < 14)
      out.push(warn('certificado TLS válido', `vence en ${days} días`));
    else out.push(pass(`certificado TLS válido (${cert.issuer}, ${days ?? '?'} días)`));
  }
  const health = await request(`${base}/healthz`);
  if (!health.ok) return [...out, fail(`web responde en ${base}`, health.error)];
  out.push(
    health.status === 200 && health.text.trim() === 'ok'
      ? pass('web: /healthz ok')
      : fail('web: /healthz ok', `HTTP ${health.status}`),
  );
  const login = await request(`${base}/ingresar`);
  out.push(
    login.status === 200
      ? pass('pantalla de ingreso')
      : fail('pantalla de ingreso', `HTTP ${login.status}`),
  );
  out.push(...checkSecurityHeaders(login.headers));
  if (!local) out.push(checkEdge(login.headers), checkPhotoOrigin(login.headers));
  const robots = await request(`${base}/robots.txt`);
  out.push(
    /Disallow:\s*\/\s*$/m.test(robots.text)
      ? pass('robots.txt: Disallow /')
      : fail('robots.txt: Disallow /'),
  );
  const live = await request(`${base}/api/v1/health`);
  out.push(
    live.status === 200 && live.json?.status === 'ok'
      ? pass('API viva por la red privada (/api/v1/health)')
      : fail('API viva (/api/v1/health)', `HTTP ${live.status}`),
  );
  const ready = await request(`${base}/api/v1/health/ready`);
  out.push(checkReadiness(ready.status, ready.json));
  const legal = await request(`${base}/api/v1/legal`);
  out.push(
    legal.status === 200 && Array.isArray(legal.json) && legal.json.length >= 2
      ? pass('documentos legales públicos')
      : fail('documentos legales públicos', `HTTP ${legal.status}`),
  );
  const terms = await request(`${base}/legal/terminos`);
  out.push(
    terms.status === 200
      ? pass('página /legal/terminos')
      : fail('página /legal/terminos', `HTTP ${terms.status}`),
  );
  const cron = await request(`${base}/api/v1/cron/maintenance`, { method: 'POST' });
  out.push(checkCronGate(cron.status));
  const key = await request(`${base}/api/v1/qr/public-key`);
  out.push(
    key.status === 401
      ? pass('rutas privadas exigen sesión (401)')
      : fail('rutas privadas exigen sesión', `HTTP ${key.status}`),
  );
  const docs = await request(`${base}/api/docs`);
  out.push(
    docs.status === 404 ? pass('Swagger apagado') : warn('Swagger apagado', `HTTP ${docs.status}`),
  );
  return out;
}

export async function mail(id, domain, opts) {
  const key = await readHidden('Clave de Resend (re_…, no se muestra): ');
  if (!/^re_\S{16,}$/.test(key)) return [fail('clave de Resend con formato re_…')];
  const auth = { authorization: `Bearer ${key}` };
  const out = [];
  const domains = await request('https://api.resend.com/domains', { headers: auth });
  if (domains.status === 401 && domains.json?.name === 'restricted_api_key')
    out.push(pass('clave de Resend con permiso "Sending access"'));
  else if (domains.status === 200)
    out.push(
      fail(
        'clave de Resend con permiso "Sending access"',
        'es Full access: créala de nuevo solo para enviar',
      ),
    );
  else return [fail('clave de Resend válida', domains.error ?? `HTTP ${domains.status}`)];
  const to = opts.to ?? 'delivered@resend.dev';
  const sent = await request('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      ...auth,
      'content-type': 'application/json',
      'idempotency-key': `check-install-${id}-${Date.now()}`,
    },
    body: JSON.stringify({
      from: `Prueba Acadexy <${id}@${mailDomain(domain)}>`,
      to: [to],
      subject: `Acadexy · prueba de instalación ${id}`,
      text: `Correo de prueba de la instalación ${id}. Si lo recibes, el envío funciona.`,
      tags: [{ name: 'template', value: 'CHECK_INSTALL' }],
    }),
  });
  if (sent.status === 200 && sent.json?.id)
    out.push(pass(`correo aceptado por Resend para ${to} (id ${sent.json.id})`));
  else if (sent.status === 403)
    out.push(
      fail(
        'correo aceptado por Resend',
        `la clave no puede enviar desde ${mailDomain(domain)} (dominio no verificado o clave limitada a otro dominio)`,
      ),
    );
  else
    out.push(
      fail('correo aceptado por Resend', sent.json?.message ?? sent.error ?? `HTTP ${sent.status}`),
    );
  return out;
}
