// B34 · `pnpm demo:dev`: runs the API and the web (development mode, ports 4000 and 3000) on
// the DEMO database created by `pnpm demo:reset`. Stop `pnpm dev` first. Ctrl+C stops both.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { demoApiEnv } from './demo-env-lib.mjs';

const ROOT = join(import.meta.dirname, '..', '..');
const DB_ENV_FILE = join(ROOT, 'packages', 'database', '.env');

function portInUse(port) {
  return new Promise((resolve) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

function pick(env) {
  const out = {};
  for (const k of ['DEMO_DATABASE_URL', 'DIRECT_URL']) if (env[k]) out[k] = env[k];
  return out;
}

async function main() {
  // Same source as demo:reset: packages/database/.env (real environment variables win).
  const dbEnv = existsSync(DB_ENV_FILE) ? parseEnv(readFileSync(DB_ENV_FILE, 'utf8')) : {};
  const apiEnv = demoApiEnv({ ...dbEnv, ...pick(process.env) }, process.env);
  for (const port of [3000, 4000]) {
    if (await portInUse(port)) {
      throw new Error(`demo: port ${port} is busy; stop \`pnpm dev\` (or the other process) first`);
    }
  }
  for (const dist of ['packages/shared/dist/index.js', 'packages/database/dist/index.js']) {
    if (!existsSync(join(ROOT, dist)))
      throw new Error(`demo: ${dist} is missing; run \`pnpm build\` once`);
  }
  console.log(
    `demo: API on http://localhost:4000 with ${new URL(apiEnv.DATABASE_URL).pathname.slice(1)}`,
  );
  console.log('demo: open http://localhost:3000 (Ctrl+C stops the demo)');
  const children = [
    spawn('pnpm', ['--filter', '@alq/api', 'dev'], {
      cwd: ROOT,
      stdio: 'inherit',
      env: { ...process.env, ...apiEnv },
    }),
    spawn('pnpm', ['--filter', '@alq/web', 'dev'], {
      cwd: ROOT,
      stdio: 'inherit',
      env: process.env,
    }),
  ];
  const stop = () => {
    for (const c of children) if (c.exitCode === null) c.kill('SIGINT');
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  for (const c of children)
    c.on('exit', (code) => {
      if (code) process.exitCode = code;
      stop();
    });
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
