// B26/B42 · variables of one Railway service, read with the CLI of the person (`railway link`
// first) or from `<dir>/<service>.json`. Never prints them.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { normalizeVariables } from './check-vars.mjs';

const run = promisify(execFile);
const ROOT = resolve(import.meta.dirname, '../..');

/** null = the service does not exist or could not be read. */
export async function readService(name, opts) {
  if (opts['from-dir']) {
    const file = join(opts['from-dir'], `${name}.json`);
    return existsSync(file) ? normalizeVariables(JSON.parse(readFileSync(file, 'utf8'))) : null;
  }
  for (const args of [['variable', 'list'], ['variables']]) {
    try {
      const { stdout } = await run('railway', [...args, '--service', name, '--json'], {
        cwd: ROOT,
        timeout: 30_000,
        maxBuffer: 4 << 20,
      });
      return normalizeVariables(JSON.parse(stdout));
    } catch {
      // Older/newer CLI syntax, or the service does not exist: try the next form. Never print stdout (values).
    }
  }
  return null;
}
