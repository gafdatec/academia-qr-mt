#!/usr/bin/env node
// B26 · checks of a new academy installation on Railway (docs/deploy/primera-instalacion.md).
//   node scripts/deploy/check-install.mjs preflight <INSTANCE_ID> [--license-key <pem>]
//   node scripts/deploy/check-install.mjs vars      <INSTANCE_ID> [--after-login] [--from-dir <dir>]
//   node scripts/deploy/check-install.mjs verify    <INSTANCE_ID> [--url <base>]
//   node scripts/deploy/check-install.mjs mail      <INSTANCE_ID> [--to <address>]
// Common: --domain <acadexy.app>. Exit 0 = no FAIL (WARN allowed), 1 = some FAIL, 2 = usage.
// Read-only: it never changes Railway, DNS or Resend, and never prints a secret value.
import {
  CRON_SERVICES,
  checkInstanceId,
  DEFAULT_DOMAIN,
  fail,
  formatResult,
  summarize,
} from './check-lib.mjs';
import { preflight } from './check-preflight.mjs';
import { checkVariables } from './check-vars.mjs';
import { mail, verify } from './check-verify.mjs';
import { readService } from './railway-vars.mjs';

const COMMANDS = ['preflight', 'vars', 'verify', 'mail'];
const FLAGS = {
  '--domain': 1,
  '--license-key': 1,
  '--url': 1,
  '--to': 1,
  '--from-dir': 1,
  '--after-login': 0,
};

function usage(message) {
  if (message) process.stderr.write(`error: ${message}\n`);
  process.stderr.write(
    `uso: node scripts/deploy/check-install.mjs <${COMMANDS.join('|')}> <INSTANCE_ID> [opciones]\n`,
  );
  process.exit(2);
}

function parse(argv) {
  const [command, id, ...rest] = argv;
  if (!COMMANDS.includes(command)) usage(command ? `comando desconocido "${command}"` : undefined);
  if (!id || id.startsWith('--')) usage('falta el INSTANCE_ID');
  const opts = {};
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    if (!(flag in FLAGS)) usage(`opción desconocida ${flag}`);
    if (FLAGS[flag] === 0) opts[flag.slice(2)] = true;
    else {
      const value = rest[++i];
      if (value === undefined || value.startsWith('--')) usage(`falta el valor de ${flag}`);
      opts[flag.slice(2)] = value;
    }
  }
  return { command, id, domain: opts.domain ?? DEFAULT_DOMAIN, opts };
}

async function vars(id, domain, opts) {
  const services = {};
  for (const name of ['api', 'web', ...CRON_SERVICES, 'db-backup'])
    services[name] = await readService(name, opts);
  if (Object.values(services).every((v) => v === null)) {
    return [
      fail(
        'variables de Railway leídas',
        'ejecuta "railway link" (workspace Acadexy, proyecto de la academia, production) y reintenta',
      ),
    ];
  }
  return checkVariables(id, domain, services, { afterLogin: opts['after-login'] === true });
}

const { command, id, domain, opts } = parse(process.argv.slice(2));
const idCheck = checkInstanceId(id);
const results =
  idCheck.level === 'FAIL' && command !== 'preflight'
    ? [idCheck]
    : await { preflight, vars, verify, mail }[command](id, domain, opts);
process.stdout.write(`\nAcadexy · ${command} · ${id}\n\n`);
for (const r of results) process.stdout.write(`${formatResult(r)}\n`);
const s = summarize(results);
process.stdout.write(
  `\npass: ${s.pass}  warn: ${s.warn}  fail: ${s.fail}\nRESULT: ${s.ok ? 'PASS' : 'FAIL'}\n`,
);
process.exit(s.ok ? 0 : 1);
