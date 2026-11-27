// B29 · node --test scripts/deploy/trial-power.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { test } from 'node:test';
import {
  KEPT_SERVICES,
  limaToday,
  OFF_ORDER,
  ON_ORDER,
  plan,
  refuseOff,
  trialTimeline,
} from './trial-power-lib.mjs';

const SCRIPT = new URL('./trial-power.mjs', import.meta.url).pathname;

test('timeline matches Mi plan: power off the day after the trial, delete 15 days later', () => {
  assert.deepEqual(trialTimeline('2026-11-01'), {
    accessUntil: '2026-11-08',
    powerOffOn: '2026-11-09',
    deleteOn: '2026-11-24',
  });
  assert.equal(trialTimeline('2026-12-18')?.deleteOn, '2027-01-10');
  assert.equal(trialTimeline('ayer'), null);
});

test('off is refused before the suspension day, without the date or without --unpaid', () => {
  assert.match(refuseOff({ today: '2026-11-09', unpaidConfirmed: true }), /--trial-start/);
  assert.match(
    refuseOff({ trialStart: '2026-11-01', today: '2026-11-08', unpaidConfirmed: true }),
    /desde el 2026-11-09/,
  );
  assert.match(
    refuseOff({ trialStart: '2026-11-01', today: '2026-11-09', unpaidConfirmed: false }),
    /--unpaid/,
  );
  assert.equal(
    refuseOff({ trialStart: '2026-11-01', today: '2026-11-09', unpaidConfirmed: true }),
    null,
  );
});

test('off: crons, web, api, Redis with railway down; Postgres never', () => {
  const steps = plan('off');
  assert.deepEqual(
    steps.map((s) => s.service),
    ['cron-billing', 'cron-maintenance', 'cron-reminders', 'cron-purge', 'web', 'api', 'Redis'],
  );
  for (const s of steps) assert.deepEqual(s.args, ['down', '--service', s.service, '--yes']);
  const all = JSON.stringify([...plan('off'), ...plan('on')]);
  assert.ok(!/postgres|volume|delete/i.test(all));
  assert.deepEqual(KEPT_SERVICES, ['Postgres']);
});

test('on: reverse order with redeploy (Redis and api before web and the crons)', () => {
  assert.deepEqual([...ON_ORDER].sort(), [...OFF_ORDER].sort());
  assert.deepEqual(
    plan('on')
      .map((s) => s.service)
      .slice(0, 3),
    ['Redis', 'api', 'web'],
  );
  for (const s of plan('on')) assert.equal(s.args[0], 'redeploy');
  assert.throws(() => plan('delete'));
});

test('Lima date is UTC-5', () => {
  assert.equal(limaToday(new Date('2026-11-09T04:59:00Z')), '2026-11-08');
  assert.equal(limaToday(new Date('2026-11-09T05:00:00Z')), '2026-11-09');
});

test('CLI: usage errors exit 2; off is refused (exit 1) without calling railway', () => {
  const node = process.execPath;
  assert.equal(spawnSync(node, [SCRIPT]).status, 2);
  assert.equal(spawnSync(node, [SCRIPT, 'off']).status, 2);
  assert.equal(spawnSync(node, [SCRIPT, 'off', 'www']).status, 2);
  assert.equal(spawnSync(node, [SCRIPT, 'off', 'losandes', '--force']).status, 2);
  const env = { ...process.env, PATH: '/nonexistent' };
  const r = spawnSync(
    node,
    [SCRIPT, 'off', 'losandes', '--trial-start', '2999-01-01', '--unpaid'],
    { env },
  );
  assert.equal(r.status, 1);
  assert.match(String(r.stdout), /la prueba sigue vigente/);
});

test('CLI: --dry-run prints the plan and never runs railway', () => {
  const out = execFileSync(
    process.execPath,
    [SCRIPT, 'off', 'losandes', '--trial-start', '2020-01-01', '--unpaid', '--dry-run'],
    { env: { ...process.env, PATH: '/nonexistent' } },
  ).toString();
  assert.match(out, /railway down --service cron-billing --yes/);
  assert.match(out, /sin tocar: Postgres/);
  assert.match(out, /borrado el 2020-01-24/);
});
