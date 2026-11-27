#!/usr/bin/env node
// B29 (decision 62) · power off an unpaid trial on its suspension day, so it stops spending on
// Railway during the 15 days before it is deleted; power it on again if the academy pays.
//   node scripts/deploy/trial-power.mjs status <INSTANCE_ID>
//   node scripts/deploy/trial-power.mjs off    <INSTANCE_ID> --trial-start AAAA-MM-DD --unpaid [--yes] [--dry-run]
//   node scripts/deploy/trial-power.mjs on     <INSTANCE_ID> [--yes] [--dry-run]
// Needs the Railway CLI linked to the project acq-<INSTANCE_ID> (workspace Acadexy, production).
// OFF removes the latest deployment of the crons, web, api and Redis (`railway down`); Postgres
// and the volumes are never touched. Exit 0 = done, 1 = a step failed or refused, 2 = usage.
import { execFile } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { promisify } from 'node:util';
import { checkInstanceId } from './check-lib.mjs';
import { KEPT_SERVICES, limaToday, plan, refuseOff, trialTimeline } from './trial-power-lib.mjs';

const execFileAsync = promisify(execFile);
const COMMANDS = ['status', 'off', 'on'];
const FLAGS = { '--trial-start': 1, '--unpaid': 0, '--yes': 0, '--dry-run': 0 };

function usage(message) {
  if (message) process.stderr.write(`error: ${message}\n`);
  process.stderr.write(
    'uso: node scripts/deploy/trial-power.mjs <status|off|on> <INSTANCE_ID> [--trial-start AAAA-MM-DD --unpaid] [--yes] [--dry-run]\n',
  );
  process.exit(2);
}

export function parse(argv) {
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
  return { command, id, opts };
}

const railway = (args) => execFileAsync('railway', args, { timeout: 120_000, maxBuffer: 4 << 20 });

async function confirm(id) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`Escribe el INSTANCE_ID (${id}) para continuar: `);
  rl.close();
  return answer.trim() === id;
}

async function linkedProject(id) {
  try {
    const { stdout } = await railway(['status', '--json']);
    const data = JSON.parse(stdout);
    const name = data?.name ?? data?.project?.name;
    if (typeof name !== 'string') {
      process.stdout.write(
        'WARN  no se pudo leer el nombre del proyecto enlazado; revísalo con "railway status"\n',
      );
      return null;
    }
    return name === `acq-${id}`
      ? null
      : `el proyecto enlazado es "${name}", no "acq-${id}" (railway link)`;
  } catch {
    return 'no se pudo leer el proyecto enlazado: instala la CLI y ejecuta "railway link"';
  }
}

async function status() {
  for (const { service } of plan('on')) {
    let state = '?';
    try {
      const { stdout } = await railway(['deployment', 'list', '--service', service, '--json']);
      const list = JSON.parse(stdout);
      state = (Array.isArray(list) ? list[0]?.status : list?.status) ?? 'sin despliegues';
    } catch {
      state = 'no se pudo leer';
    }
    process.stdout.write(`  ${service.padEnd(18)} ${state}\n`);
  }
  for (const s of KEPT_SERVICES) process.stdout.write(`  ${s.padEnd(18)} (no se toca)\n`);
  return 0;
}

async function run(command, id, opts) {
  const steps = plan(command);
  process.stdout.write(`\nAcadexy · ${command} · ${id}\n`);
  for (const s of steps) process.stdout.write(`  railway ${s.args.join(' ')}\n`);
  process.stdout.write(`  (sin tocar: ${KEPT_SERVICES.join(', ')} y los volúmenes)\n`);
  if (opts['dry-run']) return 0;
  if (!opts.yes && !(await confirm(id))) {
    process.stdout.write('Cancelado.\n');
    return 1;
  }
  let failed = 0;
  for (const s of steps) {
    try {
      await railway(s.args);
      process.stdout.write(`PASS  ${s.service}\n`);
    } catch (e) {
      failed++;
      // Never print stdout/stderr of the CLI in full: only the first line of the error.
      const first = String(e?.stderr || e?.message || '')
        .split('\n')[0]
        .slice(0, 160);
      process.stdout.write(`FAIL  ${s.service}: ${first}\n`);
      if (command === 'on') {
        process.stdout.write(
          `      en el panel: servicio ${s.service} → despliegue "Removed" → ⋮ → Redeploy\n`,
        );
      }
    }
  }
  return failed ? 1 : 0;
}

async function main() {
  const { command, id, opts } = parse(process.argv.slice(2));
  const idCheck = checkInstanceId(id);
  if (idCheck.level === 'FAIL') usage(idCheck.label);
  if (command === 'off') {
    const reason = refuseOff({
      trialStart: opts['trial-start'],
      today: limaToday(),
      unpaidConfirmed: opts.unpaid === true,
    });
    if (reason) {
      process.stdout.write(`No se apaga: ${reason}\n`);
      return 1;
    }
    const t = trialTimeline(opts['trial-start']);
    process.stdout.write(`Prueba terminada el ${t.accessUntil}; borrado el ${t.deleteOn}.\n`);
  }
  if (!opts['dry-run']) {
    const notLinked = await linkedProject(id);
    if (notLinked) {
      process.stdout.write(`No se continúa: ${notLinked}\n`);
      return 1;
    }
  }
  return command === 'status' ? status() : run(command, id, opts);
}

process.exitCode = await main();
