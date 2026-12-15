// B41 · export, import and delete one academy. Two throwaway databases built from the migration
// files: a dedicated installation with the demo seed and a pool that already has an academy with
// the SAME natural keys. Everything runs as alq_ops (SET ROLE), the role the operator uses.
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSeed } from '../prisma/seed/run.js';
import {
  deleteAcademy,
  exportAcademy,
  importAcademy,
  markDeleting,
  verifyAcademyFile,
} from '../src/academy-transfer/index.js';
import { academyTables, digestTable } from '../src/academy-transfer/tables.js';
import { createPrismaClient } from '../src/client.js';
import { rebuildDatabase, testDatabaseUrl } from './global-setup.js';
import { TEST_APP_DB_PASSWORD, TEST_SEED } from './helpers.js';

const base = new URL(testDatabaseUrl());
const urlOf = (name: string) => {
  const url = new URL(base);
  url.pathname = `/${name}`;
  return url.toString();
};
const DEDICATED = `${base.pathname.slice(1, -5)}_b41a_test`;
const POOL = `${base.pathname.slice(1, -5)}_b41b_test`;
const QR_KEY = 'Q'.repeat(43);

let admin: pg.Client;
let source: pg.Client;
let pool: pg.Client;
let dir: string;
let academyId: string;
let neighbour: string;

async function prepare(name: string): Promise<pg.Client> {
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${name}"`);
  await rebuildDatabase(urlOf(name));
  const client = new pg.Client({ connectionString: urlOf(name) });
  await client.connect();
  const roles = await readFile(join(import.meta.dirname, '../prisma/deploy/roles.sql'), 'utf8');
  await client.query('BEGIN');
  await client.query(`SELECT set_config('alq.app_password', $1, true)`, [TEST_APP_DB_PASSWORD]);
  await client.query(roles);
  await client.query('COMMIT');
  return client;
}

const one = async (db: pg.Client, sql: string, params: unknown[] = []) =>
  (await db.query(sql, params)).rows[0];

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (e: { code?: string }) => e.code ?? 'error',
  );

async function digests(db: pg.Client, id: string) {
  const out: Record<string, string> = {};
  await db.query('BEGIN');
  await db.query(`SET LOCAL timezone = 'UTC'`);
  for (const t of await academyTables(db)) out[t.name] = (await digestTable(db, t, id)).sha256;
  await db.query('COMMIT');
  return out;
}

beforeAll(async () => {
  admin = new pg.Client({ connectionString: testDatabaseUrl() });
  await admin.connect();
  source = await prepare(DEDICATED);
  pool = await prepare(POOL);
  dir = await mkdtemp(join(tmpdir(), 'alq-b41-'));
  for (const name of [DEDICATED, POOL]) {
    const prisma = createPrismaClient(urlOf(name));
    await runSeed(prisma, TEST_SEED);
    await prisma.$disconnect();
  }
  neighbour = (await one(pool, `UPDATE academies SET slug = 'vecina' RETURNING id`)).id;
  academyId = (await one(source, `SELECT id FROM academies`)).id;
  // Rows the seed does not create: append-only tables, secrets, an old photo, a queued email.
  const user = (await one(source, `SELECT id FROM users WHERE role = 'SYSTEM_ADMIN' LIMIT 1`)).id;
  const charge = await one(source, `SELECT id, student_id, site_id FROM charges LIMIT 1`);
  await source.query(
    `INSERT INTO audit_logs (id, actor_id, action, entity, entity_id, after)
     VALUES (gen_random_uuid(), $1, 'UPDATE', 'student', 'x', '{"monto": 12345678901234567890.10}')`,
    [user],
  );
  await source.query(
    `INSERT INTO legal_acceptances (id, document_id, version, content_sha256, content, profile_snapshot, user_id)
     VALUES (gen_random_uuid(), 'terms', '1.0', repeat('a', 64), 'Términos "ñ"' || chr(10) || 'línea 2', '{}', $1)`,
    [user],
  );
  await source.query(
    `INSERT INTO charge_reminders (id, charge_id, student_id, site_id, sent_by_id, client_ref)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, gen_random_uuid())`,
    [charge.id, charge.student_id, charge.site_id, user],
  );
  await source.query(
    `INSERT INTO sessions (id, user_id, family_id, refresh_token_hash, expires_at)
     VALUES (gen_random_uuid(), $1, gen_random_uuid(), repeat('b', 64), now() + interval '1 day')`,
    [user],
  );
  await source.query(
    `INSERT INTO email_outbox (id, template, to_email, subject, payload, idempotency_key, updated_at)
     VALUES (gen_random_uuid(), 'PASSWORD_RESET', 'a@example.com', 'x', '{"resetUrl": "https://x/?token=secreto", "firstName": "A"}', 'b41-1', now())`,
  );
  await source.query(
    `UPDATE students SET photo_path = 'students/' || id || '/' || id || '.jpg' WHERE id = $1`,
    [charge.student_id],
  );
  await source.query(
    `INSERT INTO subscription_licenses (id, license_id, instance_id, academy_name, plan, student_limit, period,
       starts_at, paid_until, grace_days, issued_at, customer_document_type, customer_document_number, token)
     SELECT gen_random_uuid(), gen_random_uuid(), 'academia-x', 'Academia X', 'STANDARD', 250,
       (enum_range(NULL::"LicensePeriod"))[1], '2026-11-01', '2026-12-01', 7, now(), 'RUC', '20123456786', 'ALQL1.x.y'`,
  );
  await source.query('SET ROLE alq_ops');
  await pool.query('SET ROLE alq_ops');
}, 120_000);

afterAll(async () => {
  await source?.end();
  await pool?.end();
  for (const name of [DEDICATED, POOL]) {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  }
  await admin.end();
  if (dir) await rm(dir, { recursive: true, force: true });
});

describe('B41 · export', () => {
  it('parents come before children and every academy table is covered', async () => {
    const order = (await academyTables(source)).map((t) => t.name);
    expect(order.length).toBeGreaterThanOrEqual(36);
    for (const [parent, child] of [
      ['users', 'sessions'],
      ['sites', 'students'],
      ['charges', 'attendances'],
      ['attendances', 'makeup_credits'],
      ['payments', 'payment_allocations'],
    ] as const) {
      expect(order.indexOf(parent), `${parent} < ${child}`).toBeLessThan(order.indexOf(child));
    }
  });

  it('writes a private, complete file without sessions, reset links or queued emails', async () => {
    const path = join(dir, 'a.ndjson.gz');
    const { trailer } = await exportAcademy(source, {
      slug: 'academia',
      path,
      qrPublicKey: QR_KEY,
    });
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    const text = gunzipSync(await readFile(path)).toString('utf8');
    expect(text).not.toMatch(/secreto|refresh_token_hash/);
    expect(text).toContain('"last_error": "ACADEMY_MOVED"');
    expect(text).toContain(`"photo_path": "academies/${academyId}/students/`);
    expect(text).toContain('12345678901234567890.10'); // never through a JS number
    expect(trailer.tables.students?.rows).toBeGreaterThan(0);
    expect(trailer.tables).not.toHaveProperty('sessions');
    expect((await verifyAcademyFile(path)).header.academyId).toBe(academyId);
    // an existing file is never overwritten half way: the partial name is exclusive
    await writeFile(`${path}.partial`, 'x');
    expect(await code(exportAcademy(source, { slug: 'academia', path }))).toBe('EEXIST');
    await rm(`${path}.partial`);
    expect(await code(exportAcademy(source, { slug: 'nadie', path }))).toBe('NOT_FOUND');
  });

  it('the API role can neither export nor delete', async () => {
    await source.query('RESET ROLE');
    await source.query('SET ROLE alq_app');
    const path = join(dir, 'app.gz');
    expect(await code(exportAcademy(source, { slug: 'academia', path }))).toBe('ROLE');
    expect(await code(deleteAcademy(source, { slug: 'academia', exportPath: null }))).toBe('ROLE');
    await source.query('RESET ROLE');
    await source.query('SET ROLE alq_ops');
  });
});

describe('B41 · import into a pool', () => {
  const file = () => join(dir, 'a.ndjson.gz');

  it('refuses damaged, truncated, edited and redacted files, and leaves nothing behind', async () => {
    const text = gunzipSync(await readFile(file())).toString('utf8');
    const lines = text.trimEnd().split('\n');
    const bad: Record<string, string[]> = {
      'no end': lines.slice(0, -1),
      'row missing': [...lines.slice(0, 5), ...lines.slice(6)],
      'row edited': lines.map((l, i) => (i === 3 ? l.replace('"r":{', '"r":{"x":1,') : l)),
      'text after the end': [...lines, lines[1] ?? ''],
      'other file': ['{"kind":"otro"}'],
    };
    for (const [what, content] of Object.entries(bad)) {
      const path = join(dir, 'bad.gz');
      await writeFile(path, gzipSync(`${content.join('\n')}\n`));
      expect([what, await code(importAcademy(pool, { path }))]).toEqual([what, 'FILE_DAMAGED']);
    }
    const cut = join(dir, 'cut.gz');
    const whole = await readFile(file());
    await writeFile(cut, whole.subarray(0, whole.length - 200));
    expect(await code(importAcademy(pool, { path: cut }))).toBe('FILE_DAMAGED');

    const redacted = join(dir, 'redacted.gz');
    await exportAcademy(source, { slug: 'academia', path: redacted, redact: true });
    expect(gunzipSync(await readFile(redacted)).toString('utf8')).not.toContain('$argon2');
    expect(await code(importAcademy(pool, { path: redacted }))).toBe('REDACTED');
    expect((await one(pool, `SELECT count(*)::int AS n FROM academies`)).n).toBe(1);
  });

  it('creates the academy next to another with the same users, DNIs and codes', async () => {
    const before = await digests(pool, neighbour);
    const result = await importAcademy(pool, {
      path: file(),
      slug: 'trasladada',
      name: 'Academia Trasladada',
    });
    expect(result).toMatchObject({ academyId, slug: 'trasladada' });
    expect(await digests(pool, neighbour)).toEqual(before);
    const row = await one(
      pool,
      `SELECT name, status, plan, student_limit, paid_until::text AS paid_until, qr_legacy_public_key AS qr,
              (SELECT count(*)::int FROM subscription_state s WHERE s.academy_id = a.id) AS state,
              (SELECT count(*)::int FROM sessions s WHERE s.academy_id = a.id) AS sessions
       FROM academies a WHERE id = $1`,
      [academyId],
    );
    expect(row).toEqual({
      name: 'Academia Trasladada',
      status: 'ACTIVE',
      plan: 'STANDARD',
      student_limit: 250,
      paid_until: '2026-12-01',
      qr: QR_KEY,
      state: 1,
      sessions: 0,
    });
    // same content on both sides, table by table
    const [a, b] = [await digests(source, academyId), await digests(pool, academyId)];
    delete a.sessions;
    delete b.sessions;
    expect(b).toEqual(a);
    expect(await code(importAcademy(pool, { path: file(), slug: 'otra-vez' }))).toBe('EXISTS');
  });

  it('refuses a database with another structure', async () => {
    await source.query('RESET ROLE');
    await source.query('ALTER TABLE sites ADD COLUMN b41_extra text');
    expect(await code(importAcademy(source, { path: file() }))).toBe('SCHEMA');
    await source.query('ALTER TABLE sites DROP COLUMN b41_extra');
    await source.query('SET ROLE alq_ops');
  });
});

describe('B41 · delete', () => {
  const remove = (exportPath: string | null) =>
    code(deleteAcademy(pool, { slug: 'trasladada', exportPath }));

  it('needs the DELETING mark and a file that still matches', async () => {
    const path = join(dir, 'pool.gz');
    await exportAcademy(pool, { slug: 'trasladada', path });
    expect(await remove(path)).toBe('NOT_MARKED');
    await markDeleting(pool, 'trasladada');
    await pool.query(`UPDATE sites SET name = name || ' 2' WHERE academy_id = $1`, [academyId]);
    expect(await remove(path)).toBe('MISMATCH');
    const other = join(dir, 'vecina.gz');
    await exportAcademy(pool, { slug: 'vecina', path: other });
    expect(await remove(other)).toBe('OTHER_ACADEMY');
  });

  it('append-only tables stay closed without the mark, the setting or a privileged role', async () => {
    const attempt = async (role: string, setting: string, id: string) => {
      await pool.query('RESET ROLE');
      await pool.query('BEGIN');
      await pool.query(`SET LOCAL ROLE ${role}`);
      await pool.query(`SELECT set_config('app.academy_id', $1, true)`, [id]);
      await pool.query(`SELECT set_config('alq.academy_purge', $1, true)`, [setting]);
      const result = await code(
        pool.query(`DELETE FROM legal_acceptances WHERE academy_id = $1`, [id]),
      );
      await pool.query('ROLLBACK');
      return result;
    };
    expect(await attempt('alq_ops', '', academyId)).toBe('42501');
    expect(await attempt('alq_ops', randomUUID(), academyId)).toBe('42501');
    expect(await attempt('alq_app', academyId, academyId)).toBe('42501');
    expect(await attempt('alq_ops', academyId, academyId)).toBe('ok');
    await pool.query('SET ROLE alq_ops');
  });

  it('removes every row of that academy only, and the copy brings it back the same', async () => {
    const path = join(dir, 'final.gz');
    await exportAcademy(pool, { slug: 'trasladada', path });
    const [mine, other] = [await digests(pool, academyId), await digests(pool, neighbour)];
    const result = await deleteAcademy(pool, { slug: 'trasladada', exportPath: path });
    expect(result).toMatchObject({ academyId, filesPrefix: `academies/${academyId}/` });
    expect(result.rows).toBeGreaterThan(50);
    expect((await one(pool, `SELECT count(*)::int AS n FROM academies`)).n).toBe(1);
    expect(await digests(pool, neighbour)).toEqual(other);
    await importAcademy(pool, { path });
    expect(await digests(pool, academyId)).toEqual(mine);
    expect(
      (await one(pool, `SELECT status FROM academies WHERE id = $1`, [academyId])).status,
    ).toBe('ACTIVE');
  });
});

describe('B41 · rules of the database', () => {
  it('a photo key names its academy and its student (the old form stays valid)', async () => {
    const st = await one(pool, `SELECT id FROM students WHERE academy_id = $1 LIMIT 1`, [
      academyId,
    ]);
    const set = (path: string) =>
      code(pool.query(`UPDATE students SET photo_path = $1 WHERE id = $2`, [path, st.id]));
    const file = `${randomUUID()}.webp`;
    expect(await set(`academies/${academyId}/students/${st.id}/${file}`)).toBe('ok');
    expect(await set(`students/${st.id}/${file}`)).toBe('ok');
    expect(await set(`academies/${neighbour}/students/${st.id}/${file}`)).toBe('23514');
    expect(await set(`academies/${academyId}/students/${randomUUID()}/${file}`)).toBe('23514');
    expect(await set(`academies/${academyId}/students/${st.id}/../${file}`)).toBe('23514');
  });

  it('the scheduler functions give alq_app identities only, without DELETING or busy academies', async () => {
    await pool.query('RESET ROLE');
    await pool.query('BEGIN');
    const list = async () =>
      (await pool.query(`SELECT * FROM alq_academies_for_job('billing', '2026-12-15')`)).rows;
    await pool.query('SET LOCAL ROLE alq_app');
    const all = await list();
    expect(all).toHaveLength(2);
    expect(Object.keys(all[0]).sort()).toEqual(['id', 'name', 'slug']);
    await pool.query('RESET ROLE');
    await pool.query(
      `INSERT INTO academy_jobs (academy_id, job, completed_on) VALUES ($1, 'billing', '2026-12-15')`,
      [neighbour],
    );
    expect((await list()).map((a) => a.id)).toEqual([academyId]);
    await pool.query(
      `INSERT INTO academy_jobs (academy_id, job, lease_until) VALUES ($1, 'billing', now() + interval '1 minute')`,
      [academyId],
    );
    expect(await list()).toEqual([]);
    await pool.query(
      `UPDATE academy_jobs SET lease_until = now() - interval '1 minute' WHERE academy_id = $1`,
      [academyId],
    );
    expect(await list()).toHaveLength(1);
    await pool.query(`UPDATE academies SET status = 'DELETING' WHERE id = $1`, [academyId]);
    expect(await list()).toEqual([]);
    await pool.query('ROLLBACK');
  });
});
