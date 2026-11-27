// B27 · branch guard scenarios against throwaway git repositories (bare origin + clone).
//   node --test scripts/git/branch-guard.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, describe, test } from 'node:test';

const CLI = resolve(import.meta.dirname, 'branch-guard.mjs');
const ZERO = '0'.repeat(40);
const ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
};
for (const k of Object.keys(ENV)) if (k.startsWith('GITHUB_')) delete ENV[k];

let root;
let repo;
const g = (...args) =>
  execFileSync('git', args, {
    cwd: repo,
    env: ENV,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
const sha = (ref) => g('rev-parse', ref);

function commit(file, text, msg = `edit ${file}`) {
  const p = join(repo, file);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
  g('add', '-A');
  g('commit', '-q', '-m', msg);
  return sha('HEAD');
}

function prePush(lines) {
  const r = spawnSync('node', [CLI, 'pre-push', 'origin'], {
    cwd: repo,
    env: ENV,
    input: `${lines.join('\n')}\n`,
    encoding: 'utf8',
  });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}
const line = (branch, localSha, remoteSha) =>
  `refs/heads/${branch} ${localSha} refs/heads/${branch} ${remoteSha}`;

function ciRun(event, env) {
  const path = join(root, `event-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(path, JSON.stringify(event));
  const r = spawnSync('node', [CLI, 'ci'], {
    cwd: repo,
    env: { ...ENV, GITHUB_EVENT_PATH: path, ...env },
    encoding: 'utf8',
  });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

before(() => {
  root = mkdtempSync(join(tmpdir(), 'b27-'));
  const origin = join(root, 'origin.git');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin], { env: ENV });
  repo = join(root, 'dev');
  execFileSync('git', ['clone', '-q', origin, repo], { env: ENV, stdio: 'ignore' });
  g('switch', '-q', '-c', 'main');
  commit('packages/shared/src/brand.ts', "export const name = 'Acadexy';\n");
  commit('apps/api/src/app.ts', 'v1\n');
  g('push', '-q', 'origin', 'main');
  // academy branch with brand changes only
  g('switch', '-q', '-c', 'academia/los-andes');
  commit('packages/shared/src/brand.ts', "export const name = 'Los Andes';\n");
  commit('apps/web/public/brand/logo.png', 'png');
  commit('apps/web/src/app/globals.css', ':root{}\n');
  g('push', '-q', 'origin', 'academia/los-andes');
  g('switch', '-q', 'main');
});
after(() => rmSync(root, { recursive: true, force: true }));

describe('pre-push', () => {
  test('fast-forward of main passes', () => {
    const old = sha('origin/main');
    const next = commit('apps/api/src/app.ts', 'v2\n');
    assert.equal(prePush([line('main', next, old)]).code, 0);
    g('push', '-q', 'origin', 'main');
  });

  test('deleting main or an academy branch is blocked', () => {
    const r = prePush([`(delete) ${ZERO} refs/heads/main ${sha('origin/main')}`]);
    assert.equal(r.code, 1);
    assert.match(r.out, /borrar la rama main/);
    const a = prePush([
      `(delete) ${ZERO} refs/heads/academia/los-andes ${sha('origin/academia/los-andes')}`,
    ]);
    assert.equal(a.code, 1);
  });

  test('rewriting main (force push) is blocked', () => {
    const rewritten = g(
      'commit-tree',
      `${sha('main')}^{tree}`,
      '-p',
      sha('main~1'),
      '-m',
      'rewrite',
    );
    const r = prePush([line('main', rewritten, sha('origin/main'))]);
    assert.equal(r.code, 1);
    assert.match(r.out, /reescribe el historial/);
  });

  test('unknown remote commit asks for a fetch', () => {
    const r = prePush([line('main', sha('main'), 'f'.repeat(40))]);
    assert.equal(r.code, 1);
    assert.match(r.out, /git fetch origin/);
  });

  test('academy branch with brand files only passes; outside files are blocked', () => {
    g('switch', '-q', 'academia/los-andes');
    const old = sha('origin/academia/los-andes');
    const ok = commit('packages/shared/src/brand.ts', "export const name = 'Los Andes FC';\n");
    assert.equal(prePush([line('academia/los-andes', ok, old)]).code, 0);
    g('push', '-q', 'origin', 'academia/los-andes');
    const bad = commit('apps/api/src/app.ts', 'hack\n');
    const r = prePush([line('academia/los-andes', bad, ok)]);
    assert.equal(r.code, 1);
    assert.match(r.out, /apps\/api\/src\/app\.ts/);
    g('reset', '-q', '--hard', ok);
    g('switch', '-q', 'main');
  });

  test('updating an academy branch by merging origin/main passes', () => {
    g('switch', '-q', 'academia/los-andes');
    const old = sha('HEAD');
    g('merge', '-q', '--no-edit', 'origin/main');
    assert.equal(prePush([line('academia/los-andes', sha('HEAD'), old)]).code, 0);
    g('push', '-q', 'origin', 'academia/los-andes');
    g('switch', '-q', 'main');
  });

  test('merging an academy branch into main is blocked (merge and fast-forward)', () => {
    const old = sha('origin/main');
    g('merge', '-q', '--no-ff', '--no-edit', 'origin/academia/los-andes');
    const r = prePush([line('main', sha('HEAD'), old)]);
    assert.equal(r.code, 1);
    assert.match(r.out, /rama academia\/los-andes/);
    g('reset', '-q', '--hard', old);
    g('merge', '-q', '--ff-only', 'origin/academia/los-andes');
    assert.equal(prePush([line('main', sha('HEAD'), old)]).code, 1);
    g('reset', '-q', '--hard', old);
  });

  test('main commits already merged into a local academy branch do not count', () => {
    const old = sha('origin/main');
    const next = commit('apps/api/src/app.ts', 'v3\n');
    g('switch', '-q', 'academia/los-andes');
    g('merge', '-q', '--no-edit', 'main');
    g('switch', '-q', 'main');
    assert.equal(prePush([line('main', next, old)]).code, 0);
    g('push', '-q', 'origin', 'main');
    g('switch', '-q', 'academia/los-andes');
    g('reset', '-q', '--hard', 'origin/academia/los-andes');
    g('switch', '-q', 'main');
  });

  test('brand change on main passes with a warning', () => {
    const old = sha('origin/main');
    const next = commit('packages/shared/src/brand.ts', "export const name = 'Acadexy 2';\n");
    const r = prePush([line('main', next, old)]);
    assert.equal(r.code, 0);
    assert.match(r.out, /WARN {2}main: main cambia archivos de marca/);
    g('reset', '-q', '--hard', old);
  });

  test('other branches and tags are not guarded', () => {
    const r = prePush([
      `refs/heads/feature/x ${sha('main~1')} refs/heads/feature/x ${sha('main')}`,
      `refs/tags/v1 ${sha('main')} refs/tags/v1 ${ZERO}`,
    ]);
    assert.equal(r.code, 0);
  });
});

describe('ci', () => {
  test('forced push to a protected branch fails', () => {
    const r = ciRun(
      { before: sha('origin/main~1'), after: sha('origin/main'), forced: true },
      { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', GITHUB_SHA: sha('origin/main') },
    );
    assert.equal(r.code, 1);
    assert.match(r.out, /push forzado/);
  });

  test('normal push to an academy branch passes; outside files fail', () => {
    const tip = sha('origin/academia/los-andes');
    const env = {
      GITHUB_EVENT_NAME: 'push',
      GITHUB_REF: 'refs/heads/academia/los-andes',
      GITHUB_SHA: tip,
    };
    assert.equal(ciRun({ before: sha(`${tip}~1`), after: tip, forced: false }, env).code, 0);
    g('switch', '-q', 'academia/los-andes');
    const bad = commit('apps/web/src/app/page.tsx', 'x\n');
    g('switch', '-q', 'main');
    const r = ciRun({ before: tip, after: bad, forced: false }, { ...env, GITHUB_SHA: bad });
    assert.equal(r.code, 1);
    g('branch', '-q', '-f', 'academia/los-andes', tip);
  });

  test('pull request from an academy branch fails', () => {
    const r = ciRun(
      { pull_request: { head: { ref: 'academia/los-andes' } } },
      {
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_HEAD_REF: 'academia/los-andes',
        GITHUB_SHA: sha('main'),
      },
    );
    assert.equal(r.code, 1);
  });

  test('pull request from a feature branch passes', () => {
    g('switch', '-q', '-c', 'feature/ok', 'origin/main');
    const tip = commit('apps/api/src/app.ts', 'v4\n');
    g('switch', '-q', 'main');
    const r = ciRun(
      { pull_request: { head: { ref: 'feature/ok' } } },
      { GITHUB_EVENT_NAME: 'pull_request', GITHUB_HEAD_REF: 'feature/ok', GITHUB_SHA: tip },
    );
    assert.equal(r.code, 0, r.out);
  });

  test('other events and unguarded branches are skipped', () => {
    assert.equal(ciRun({}, { GITHUB_EVENT_NAME: 'workflow_dispatch' }).code, 0);
    const r = ciRun(
      { forced: true },
      { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/feature/x' },
    );
    assert.equal(r.code, 0);
  });
});
