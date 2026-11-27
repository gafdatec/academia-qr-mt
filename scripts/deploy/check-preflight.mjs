// B26 · `preflight`: before creating anything in Railway (INSTANCE_ID, DNS, Resend records,
// tools, license key, academy branch). Read-only.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { academyHost, checkInstanceId, fail, mailDomain, pass, warn } from './check-lib.mjs';
import { dns, dnsWorks, request } from './check-net.mjs';

const run = promisify(execFile);
const ROOT = resolve(import.meta.dirname, '../..');
export const hasAny = (list, test) => Array.isArray(list) && list.some(test);
export const dnsUnreachable = (label) =>
  warn(label, 'no se pudo consultar el DNS (¿sin Internet?)');

function insideGitRepo(path) {
  let dir = dirname(resolve(path));
  for (;;) {
    if (existsSync(join(dir, '.git'))) return true;
    const parent = dirname(dir);
    if (parent === dir) return false;
    dir = parent;
  }
}

/** The academy subdomain must be free; the shared Resend records must already exist. */
async function dnsChecks(id, domain) {
  const out = [];
  if (!(await dnsWorks())) {
    return [
      warn('DNS consultado', 'no se pudo consultar el DNS público: repite preflight con Internet'),
    ];
  }
  const host = academyHost(id, domain);
  const [cname, a] = await Promise.all([dns('CNAME', host), dns('A', host)]);
  if (cname === null && a === null) out.push(dnsUnreachable(`${host} libre en el DNS`));
  else if (!cname?.length && !a?.length) out.push(pass(`${host} libre en el DNS`));
  else out.push(warn(`${host} libre en el DNS`, 'ya tiene un registro: ¿es una reinstalación?'));

  const md = mailDomain(domain);
  const [dkim, mx, spf, dmarcSub, dmarcRoot] = await Promise.all([
    dns('TXT', `resend._domainkey.${md}`),
    dns('MX', `send.${md}`),
    dns('TXT', `send.${md}`),
    dns('TXT', `_dmarc.${md}`),
    dns('TXT', `_dmarc.${domain}`),
  ]);
  const record = (list, test, label, hint) =>
    out.push(
      list === null ? dnsUnreachable(label) : hasAny(list, test) ? pass(label) : fail(label, hint),
    );
  record(dkim, (t) => t.includes('p='), `Resend: DKIM de ${md}`, 'falta el TXT resend._domainkey');
  record(mx, (h) => h.endsWith('amazonses.com'), `Resend: MX de rebotes send.${md}`);
  record(
    spf,
    (t) => t.startsWith('v=spf1') && t.includes('amazonses.com'),
    `Resend: SPF de send.${md}`,
  );
  const dmarc = [...(dmarcSub ?? []), ...(dmarcRoot ?? [])];
  out.push(
    hasAny(dmarc, (t) => t.startsWith('v=DMARC1'))
      ? pass('DMARC publicado')
      : warn('DMARC publicado', `agrega TXT _dmarc.${domain}`),
  );
  return out;
}

export async function preflight(id, domain, opts) {
  const out = [checkInstanceId(id)];
  out.push(...(await dnsChecks(id, domain)));

  const site = await request(`https://${domain}/`);
  out.push(
    site.status === 200
      ? pass(`sitio https://${domain} en línea`)
      : warn(`sitio https://${domain} en línea`, site.error ?? `HTTP ${site.status}`),
  );

  const major = Number(process.versions.node.split('.')[0]);
  out.push(
    major >= 24
      ? pass(`Node ${process.versions.node}`)
      : warn(
          `Node 24+ (tienes ${process.versions.node})`,
          'issue-license.mjs y el repo piden Node 24',
        ),
  );
  try {
    await run('railway', ['--version'], { timeout: 10_000 });
    out.push(pass('Railway CLI instalada'));
  } catch {
    out.push(
      warn(
        'Railway CLI instalada',
        'la necesita el comando vars: bash <(curl -fsSL railway.com/install.sh)',
      ),
    );
  }
  if (!opts['license-key'])
    out.push(
      warn(
        'clave de licencias encontrada',
        'pasa --license-key ~/gafdatec/licencias/gafdatec-license.pem',
      ),
    );
  else if (!existsSync(opts['license-key']))
    out.push(fail('clave de licencias encontrada', 'el archivo no existe'));
  else if (insideGitRepo(opts['license-key']))
    out.push(fail('clave de licencias fuera de un repositorio git', 'muévela fuera del repo'));
  else out.push(pass('clave de licencias encontrada y fuera del repo'));

  try {
    const { stdout } = await run('git', ['ls-remote', '--heads', 'origin', `academia/${id}`], {
      cwd: ROOT,
      timeout: 20_000,
    });
    out.push(
      stdout.trim()
        ? pass(`rama academia/${id} en GitHub`)
        : warn(`rama academia/${id} en GitHub`, 'créala en el paso 3 de la guía'),
    );
  } catch {
    out.push(warn(`rama academia/${id} en GitHub`, 'no se pudo consultar origin'));
  }
  return out;
}
