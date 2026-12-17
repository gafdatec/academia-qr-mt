// F40 + F41 · brand CHECKs of `academies` and the functions behind the instant trial, as alq_app.
import { createHash, randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

const DATA = {
  brand: {
    academyName: 'Academia Ñandú',
    shortName: 'Ñandú',
    initials: 'ÑA',
    primaryColor: '#C8102E',
    province: 'Huancayo',
  },
  access: { replyToEmail: 'hola@nandu.example' },
};

interface OpenInput {
  id?: string;
  slug?: string;
  exact?: boolean;
  token?: string;
  email?: string;
  document?: string;
  hours?: number;
  limit?: number;
}

async function open(o: OpenInput = {}): Promise<{ result: string; slug: string | null }> {
  const { rows } = await app.query(
    `SELECT * FROM alq_trial_signup_open($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      o.id ?? randomUUID(),
      o.slug ?? 'nandu',
      o.exact ?? true,
      sha(o.token ?? randomUUID()),
      sha(o.email ?? randomUUID()),
      o.document ?? '70000001',
      JSON.stringify(DATA),
      o.hours ?? 24,
      o.limit ?? 50,
    ],
  );
  return rows[0];
}

const take = async (token: string, academy = randomUUID()) =>
  (await app.query(`SELECT * FROM alq_trial_signup_take($1, $2, 7)`, [sha(token), academy]))
    .rows[0] as { result: string; slug: string | null; data: typeof DATA | null };

describe('F41 · trial_signups', () => {
  it('alq_app cannot touch the table nor create an academy by itself', async () => {
    await inRollback(app, async () => {
      await expectSqlError(app, 'SELECT 1 FROM trial_signups', [], '42501');
      await expectSqlError(app, 'DELETE FROM trial_signups', [], '42501');
      await expectSqlError(
        app,
        `INSERT INTO academies (id, slug, name, updated_at) VALUES (gen_random_uuid(), 'x-1', 'X', now())`,
        [],
        '42501',
      );
    });
  });

  it('open → take creates a TRIAL of 7 days with its brand and forgets the personal data', async () => {
    await inRollback(app, async () => {
      expect(await open({ token: 'a' })).toEqual({ result: 'OK', slug: 'nandu' });
      const academy = randomUUID();
      await app.query(`SELECT set_config('app.academy_id', $1, true)`, [academy]);
      const taken = await take('a', academy);
      expect(taken).toMatchObject({ result: 'OK', slug: 'nandu', data: DATA });
      const { rows } = await app.query(
        `SELECT id, status, name, short_name, initials, subtitle, primary_color, province, reply_to,
                plan, student_limit, paid_until,
                round(extract(epoch FROM trial_ends_at - now()) / 86400)::int AS days
         FROM academies`,
      );
      expect(rows).toEqual([
        {
          id: academy,
          status: 'TRIAL',
          name: 'Academia Ñandú',
          short_name: 'Ñandú',
          initials: 'ÑA',
          subtitle: null,
          primary_color: '#c8102e',
          province: 'Huancayo',
          reply_to: 'hola@nandu.example',
          plan: null,
          student_limit: null,
          paid_until: null,
          days: 7,
        },
      ]);
      // the same link again: its academy, without the data
      expect(await take('a')).toEqual({ result: 'CREATED', slug: 'nandu', data: null });
      await app.query('RESET app.academy_id');
    });
  });

  it('a retry keeps one signup and only the newest link works', async () => {
    await inRollback(app, async () => {
      const id = randomUUID();
      await open({ id, token: 'a', email: 'm' });
      expect(await open({ id, token: 'b', email: 'm' })).toEqual({ result: 'OK', slug: 'nandu' });
      expect((await take('a')).result).toBe('INVALID');
      // corrected data (new id, same email): its own subdomain is not "taken"
      expect((await open({ token: 'c', email: 'm' })).result).toBe('OK');
      expect((await take('b')).result).toBe('INVALID');
      expect((await take('c')).result).toBe('OK');
    });
  });

  it('a signup that already has its academy answers CREATED', async () => {
    await inRollback(app, async () => {
      const id = randomUUID();
      await open({ id, token: 'a' });
      await take('a');
      expect(await open({ id, token: 'b' })).toEqual({ result: 'CREATED', slug: 'nandu' });
    });
  });

  it('subdomains: taken, pending, reserved and malformed; a proposed one gets a number', async () => {
    await inRollback(app, async () => {
      for (const slug of ['academia', 'www', 'registro', 'a', 'xn--a', '-ab', 'Ab']) {
        expect([slug, (await open({ slug })).result]).toEqual([slug, 'SLUG_TAKEN']);
      }
      expect((await open()).slug).toBe('nandu');
      expect((await open()).result).toBe('SLUG_TAKEN');
      expect((await open({ exact: false })).slug).toBe('nandu-2');
      expect((await open({ exact: false })).slug).toBe('nandu-3');
      const long = 'a'.repeat(40);
      expect((await open({ slug: long })).slug).toBe(long);
      expect((await open({ slug: long, exact: false })).slug).toBe(`${'a'.repeat(36)}-2`);
    });
  });

  it('daily limit, and expired links open nothing', async () => {
    await inRollback(app, async () => {
      await open({ slug: 'uno-a', limit: 2 });
      await open({ slug: 'dos-a', limit: 2 });
      expect((await open({ slug: 'tres-a', limit: 2 })).result).toBe('DAILY_LIMIT');
      await open({ slug: 'cuatro-a', token: 'old', hours: -1 });
      expect((await take('old')).result).toBe('INVALID');
      const purged = await app.query('SELECT alq_trial_signups_purge() AS n');
      expect(purged.rows[0].n).toBe(1);
    });
  });

  it('a document with an academy does not get a second trial', async () => {
    await inRollback(owner, async () => {
      const { rows } = await owner.query<{ id: string }>(
        `INSERT INTO academies (id, slug, name, updated_at)
         VALUES (gen_random_uuid(), 'con-perfil', 'Con perfil', now()) RETURNING id`,
      );
      await owner.query(`SELECT set_config('app.academy_id', $1, true)`, [rows[0]?.id]);
      await owner.query(
        `INSERT INTO academy_profile (customer_type, legal_name, document_type, document_number, address, email, phone, updated_at)
         VALUES ('PERSON', 'Ana Ríos Paz', 'DNI', '70000009', 'Av. Uno 123, Lima', 'a@b.pe', '999888777', now())`,
      );
      await owner.query('SET LOCAL ROLE alq_app');
      const { rows: out } = await owner.query(
        `SELECT result FROM alq_trial_signup_open(gen_random_uuid(), 'otra', true, $1, $1, '70000009', '{}', 24, 50)`,
        [sha('x')],
      );
      expect(out[0].result).toBe('TRIAL_USED');
    });
  });

  it('reserved subdomains are the same in the CHECK, the function and @alq/shared', async () => {
    const { readFile } = await import('node:fs/promises');
    const { join } = await import('node:path');
    const shared = await readFile(join(import.meta.dirname, '../../shared/src/signup.ts'), 'utf8');
    const list = /RESERVED_SUBDOMAINS = \[([^\]]+)\]/.exec(shared)?.[1] ?? '';
    const names = [...list.matchAll(/'([a-z]+)'/g)].map((m) => m[1]).sort();
    const { rows } = await owner.query<{ src: string }>(
      `SELECT pg_get_constraintdef(oid) AS src FROM pg_constraint WHERE conname = 'academies_slug_reserved_chk'
       UNION ALL SELECT substring(prosrc FROM 'NOT IN \\(([^)]+)\\)') FROM pg_proc WHERE proname = 'alq_slug_free'`,
    );
    expect(rows).toHaveLength(2);
    for (const { src } of rows) {
      expect([...src.matchAll(/'([a-z]+)'/g)].map((m) => m[1]).sort()).toEqual(names);
    }
  });
});

describe('F40 · brand columns', () => {
  it('the logo must be a file of the academy, in its own folder', async () => {
    await inRollback(owner, async () => {
      const { rows } = await owner.query<{ id: string }>(`SELECT id FROM academies LIMIT 1`);
      const id = rows[0]?.id as string;
      const set = 'UPDATE academies SET logo_path = $2 WHERE id = $1';
      for (const path of [
        `academies/${randomUUID()}/brand/logo.png`,
        `academies/${id}/students/a.png`,
        `academies/${id}/brand/../students/a.png`,
        `academies/${id}/brand/logo.svg`,
      ]) {
        await expectSqlError(owner, set, [id, path], '23514');
      }
      await owner.query(set, [id, `academies/${id}/brand/logo-1.png`]);
    });
  });
});
