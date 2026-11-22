// B17 · helpers shared by keygen.mjs and issue-license.mjs (GafdaTec's PC only).
// Self-contained on purpose (node:crypto, no workspace build needed). The token format must stay
// identical to packages/shared/src/license.ts (checked by apps/api/test/b17-subscription*.e2e).
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export const LICENSE_PREFIX = 'ALQL1';
export const PLANS = { BASIC: 80, STANDARD: 250, MULTISITE: null };
export const PERIODS = ['MONTHLY', 'ANNUAL'];
export const INSTANCE_ID_RE = /^[a-z0-9][a-z0-9-]{1,62}$/;

export function fail(message) {
  process.stderr.write(`error: ${message}\n`);
  process.exit(1);
}

/** `--name value` pairs; unknown flags are an error (typos never issue a wrong license). */
export function parseArgs(argv, allowed) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (!flag?.startsWith('--') || !allowed.includes(flag.slice(2))) fail(`unknown option ${flag}`);
    if (value === undefined || value.startsWith('--')) fail(`missing value for ${flag}`);
    out[flag.slice(2)] = value;
  }
  return out;
}

/** The private key must never live inside a git working tree (it could be committed). */
export function assertOutsideRepo(path) {
  let dir = dirname(resolve(path));
  for (;;) {
    if (existsSync(resolve(dir, '.git'))) {
      fail(`refusing to use a private key inside a git repository (${dir}): keep it outside`);
    }
    const parent = dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}

export function isIsoDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

export function limaToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
}
