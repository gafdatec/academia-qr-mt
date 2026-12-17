// PB14 · functions behind the provisioning of a pool, as alq_app (the role of the API).
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { academyTables } from '../src/academy-transfer/tables.js';
import { ensureAppRole, expectSqlError, inRollback, pgForTests } from './helpers.js';

let owner: pg.Client;
let app: pg.Client;

beforeAll(async () => {
  const url = await ensureAppRole();
  owner = pgForTests();
  app = new pg.Client({ connectionString: url });
  await Promise.all([owner.connect(), app.connect()]);
});
afterAll(async () => {
  await Promise.all([owner.end(), app.end()]);
});

const BRAND = {
  name: 'Academia Ñandú',
  shortName: 'Ñandú',
  initials: 'ÑA',
  subtitle: null,
  primaryColor: '#C8102E',
  province: 'Huancayo',
  replyTo: 'hola@nandu.example',
};
const STATE = {
  status: 'TRIAL',
  plan: null,
  studentLimit: null,
  paidUntil: null,
  addons: { whatsappApi: false, paymentGateway: false },
  emailsEnabled: true,
};
const create = async (o: { id?: string; slug?: string; signup?: string | null } = {}) =>
  (
    await app.query(`SELECT * FROM alq_provision_create($1, $2, $3, $4, $5, 7)`, [
      o.id ?? randomUUID(),
      o.slug ?? 'nandu',
      o.signup ?? null,
      JSON.stringify(BRAND),
      JSON.stringify(STATE),
    ])
  ).rows[0] as { result: string; id: string | null };
const call = async (fn: string, ...params: unknown[]) =>
  (await app.query(`SELECT ${fn}(${params.map((_, i) => `$${i + 1}`).join(', ')}) AS r`, params))
    .rows[0].r;
const tables = async () => (await academyTables(app)).map((t) => t.name).reverse();

describe('PB14 · alq_provision_*', () => {
  it('only alq_app and alq_ops may call them; alq_app still cannot write academies', async () => {
    const { rows } = await owner.query<{ f: string; public: boolean; app: boolean; def: boolean }>(
      `SELECT p.proname AS f, has_function_privilege('alq_app', p.oid, 'EXECUTE') AS app,
              p.prosecdef AS def, p.proacl IS NULL OR EXISTS (
                SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee = 0) AS public
       FROM pg_proc p WHERE p.proname LIKE 'alq\\_provision\\_%'`,
    );
    expect(rows).toHaveLength(9);
    for (const row of rows) expect(row).toMatchObject({ public: false, app: true, def: true });
    await inRollback(app, async () => {
      await expectSqlError(app, `UPDATE academies SET plan = 'BASIC'`, [], '42501');
      await expectSqlError(app, 'DELETE FROM academies', [], '42501');
    });
  });

  it('create: one academy per id and per signup, free subdomain, trial clock of the pool', async () => {
    await inRollback(app, async () => {
      const signup = randomUUID();
      const first = await create({ signup });
      expect(first.result).toBe('OK');
      expect(await create({ id: first.id as string, slug: 'otra' })).toEqual({
        result: 'EXISTS',
        id: first.id,
      });
      expect(await create({ signup, slug: 'otra' })).toEqual({ result: 'EXISTS', id: first.id });
      for (const slug of ['nandu', 'panel', 'A', 'a--b']) {
        expect([slug, (await create({ slug })).result]).toEqual([slug, 'SLUG_TAKEN']);
      }
      const a = await call('alq_provision_read', first.id);
      expect(a).toMatchObject({
        name: 'Academia Ñandú',
        primaryColor: '#c8102e',
        signupId: signup,
      });
      expect(a.trialEndsAt).not.toBeNull();
    });
  });

  it('a trial confirmed from the site keeps its signup', async () => {
    await inRollback(app, async () => {
      const id = randomUUID();
      const hash = 'a'.repeat(64);
      await app.query(
        `SELECT * FROM alq_trial_signup_open($1, 'nandu', true, $2, $2, '70000001',
        $3, 24, 1000)`,
        [id, hash, JSON.stringify({ brand: { ...BRAND, academyName: 'Ñandú' }, access: {} })],
      );
      const academy = randomUUID();
      await app.query(`SELECT * FROM alq_trial_signup_take($1, $2, 7)`, [hash, academy]);
      expect((await call('alq_provision_read', academy)).signupId).toBe(id);
    });
  });

  it('state: no back door to DELETING; a logo only of its own folder', async () => {
    await inRollback(app, async () => {
      const { id } = await create();
      const state = (o: object) =>
        [id, JSON.stringify({ ...STATE, ...o })] as [string | null, string];
      const sql = 'SELECT alq_provision_state($1, $2)';
      await expectSqlError(app, sql, state({ status: 'DELETING' }), '23514');
      await expectSqlError(app, sql, state({ status: null }), '23502');
      const logo = 'SELECT alq_provision_logo($1, $2)';
      const other = `academies/${randomUUID()}/brand/x.png`;
      await expectSqlError(app, logo, [id, other], '23514');
      expect(await call('alq_provision_logo', id, `academies/${id}/brand/x.png`)).toBe('OK');
      expect(await call('alq_provision_state', randomUUID(), STATE)).toBe('NOT_FOUND');
    });
  });

  it('purge: marked, with every table, and nothing of the neighbours', async () => {
    await inRollback(app, async () => {
      const { id } = await create();
      const sql = 'SELECT alq_provision_purge($1, $2)';
      const all = await tables();
      await expectSqlError(app, sql, [id, all], '42501');
      expect(await call('alq_provision_mark', id, true)).toBe('OK');
      expect(await call('alq_provision_state', id, JSON.stringify(STATE))).toBe('DELETING');
      await expectSqlError(app, sql, [id, all.slice(1)], '22023');
      await expectSqlError(app, sql, [id, [...all.slice(1), 'academies']], '22023');
      const before = await app.query('SELECT count(*)::int AS n FROM alq_provision_read()');
      expect(Number(await call('alq_provision_purge', id, all))).toBeGreaterThanOrEqual(2);
      const after = await app.query('SELECT count(*)::int AS n FROM alq_provision_read()');
      expect(after.rows[0].n).toBe(before.rows[0].n - 1);
    });
  });
});
