#!/usr/bin/env node
// B27 · branch guard (decision 58): protects main and academia/* without GitHub rulesets.
//   node scripts/git/branch-guard.mjs pre-push <remote>   (lefthook pre-push; refs on stdin)
//   node scripts/git/branch-guard.mjs ci                  (GitHub Actions, job branch-guard)
// Exit 0 = allowed, 1 = blocked, 2 = usage. Never changes the repository.
import { readFileSync } from 'node:fs';
import {
  ACADEMY_PREFIX,
  branchOf,
  checkUpdate,
  git,
  isProtectedBranch,
  MAIN,
  parsePrePush,
} from './branch-guard-lib.mjs';

// GitHub Actions variables, read only in `ci` mode (not a Turbo task).
const { env } = process;
const out = (s) => process.stdout.write(`${s}\n`);
const err = (s) => process.stderr.write(`${s}\n`);

function report(results) {
  let failed = false;
  for (const { branch, errors, warnings } of results) {
    for (const w of warnings) out(`WARN  ${branch}: ${w}`);
    for (const e of errors) {
      err(`FAIL  ${branch}: ${e}`);
      failed = true;
    }
    if (errors.length === 0) out(`PASS  ${branch}`);
  }
  if (failed) {
    err(
      '\nGuardia de ramas (B27): push bloqueado. Ver docs/deploy/primera-instalacion.md §3 y §12.',
    );
    return 1;
  }
  return 0;
}

function prePush(remote) {
  if (!remote) {
    err('uso: branch-guard.mjs pre-push <remote>');
    return 2;
  }
  let input = '';
  try {
    input = readFileSync(0, 'utf8');
  } catch {
    input = '';
  }
  const results = [];
  for (const u of parsePrePush(input)) {
    const branch = branchOf(u.remoteRef);
    if (!branch || !isProtectedBranch(branch)) continue;
    const r = checkUpdate({ branch, oldSha: u.remoteSha, newSha: u.localSha, remote });
    results.push({ branch, ...r });
  }
  return report(results);
}

function readEvent() {
  const path = env.GITHUB_EVENT_PATH;
  if (!path) return {};
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return {};
  }
}

function ci() {
  const name = env.GITHUB_EVENT_NAME ?? '';
  const event = readEvent();
  const remote = 'origin';
  if (name === 'push') {
    const branch = branchOf(env.GITHUB_REF ?? '');
    if (!branch || !isProtectedBranch(branch)) {
      out(`SKIP  ${branch ?? env.GITHUB_REF}: rama sin guardia`);
      return 0;
    }
    const newSha = event.after || env.GITHUB_SHA;
    const forced = event.forced === true;
    const r = checkUpdate({ branch, oldSha: event.before, newSha, remote, forced });
    return report([{ branch, ...r }]);
  }
  if (name === 'pull_request') {
    const head = env.GITHUB_HEAD_REF ?? event.pull_request?.head?.ref ?? '';
    if (head.startsWith(ACADEMY_PREFIX)) {
      return report([
        {
          branch: MAIN,
          errors: [`el PR viene de ${head}: una rama de academia nunca se fusiona en main`],
          warnings: [],
        },
      ]);
    }
    const newSha = env.GITHUB_SHA;
    if (!newSha) {
      err('FAIL  main: falta GITHUB_SHA');
      return 1;
    }
    // Base = where the PR leaves main (always an ancestor of the merge ref).
    const oldSha = git(['merge-base', `refs/remotes/${remote}/${MAIN}`, newSha]);
    const r = checkUpdate({ branch: MAIN, oldSha, newSha, remote });
    return report([{ branch: `${MAIN} (PR desde ${head})`, ...r }]);
  }
  out(`SKIP  evento ${name || 'desconocido'}: sin guardia`);
  return 0;
}

const [mode, arg] = process.argv.slice(2);
let code = 2;
try {
  if (mode === 'pre-push') code = prePush(arg);
  else if (mode === 'ci') code = ci();
  else err('uso: branch-guard.mjs pre-push <remote> | ci');
} catch (e) {
  err(`FAIL  guardia de ramas: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
  code = 1;
}
process.exit(code);
