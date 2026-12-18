// B39 (ADR-0001 §4) · tenant isolation with two academies, as the runtime role alq_app.
//
// Layer 2 (database): RLS policies `alq_tenant` + `app.academy_id`. Checked with SET ROLE inside
// rolled-back transactions (no rows survive).
// Layers 1 + 2 together: the API's client (`createTenantPrismaClient`: AcademyPool + Prisma
// extension) logged in as alq_app against committed rows of a second academy, removed at the end.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript deploy script without types
import { reservePoolAcademy, setDeploymentSlug } from '../scripts/deployment-slug.mjs';
import { createTenantPrismaClient, type TenantPrismaClient } from '../src/client.js';
import { AcademyContextError, runGlobal, runInAcademy } from '../src/tenant-context.js';
import { ensureAppRole, expectSqlError, inRollback, pgForTests } from './helpers.js';

const RLS_VIOLATION = '42501';

let owner: pg.Client;
let appUrl: string;
let academyA: string;

beforeAll(async () => {
  appUrl = await ensureAppRole();
  owner = pgForTests();
  await owner.connect();
  academyA = (await owner.query<{ id: string }>(`SELECT id FROM academies WHERE slug = 'academia'`))
    .rows[0]?.id as string;
});
afterAll(async () => {
  await owner.end();
});

const one = async (db: pg.Client, sql: string, params: unknown[] = []): Promise<string> =>
  (await db.query<{ id: string }>(sql, params)).rows[0]?.id ?? '';

const newAcademy = (db: pg.Client, slug: string) =>
  one(
    db,
    `INSERT INTO academies (id, slug, name, updated_at)
     VALUES (gen_random_uuid(), $1::varchar, 'Academia ' || $1::varchar, now()) RETURNING id`,
    [slug],
  );

const useAcademy = (db: pg.Client, id: string) =>
  db.query(`SELECT set_config('app.academy_id', $1, true)`, [id]);

const site = (db: pg.Client, code: string) =>
  one(
    db,
    `INSERT INTO sites (id, code, name, address, district, updated_at)
     VALUES (gen_random_uuid(), $1::varchar, 'Local ' || $1::varchar, 'Av. 1', 'Lima', now()) RETURNING id`,
    [code],
  );

const student = (db: pg.Client, siteId: string, dni: string) =>
  one(
    db,
    `INSERT INTO students (id, site_id, first_name, last_name, document_number, birth_date, enrollment_date, updated_at)
     VALUES (gen_random_uuid(), $1, 'Ana', 'Ríos', $2, '2015-01-01', '2026-01-05', now()) RETURNING id`,
    [siteId, dni],
  );

/** Every academy table (has academy_id). */
async function academyTables(db: pg.Client): Promise<string[]> {
  const { rows } = await db.query<{ t: string }>(
    `SELECT c.relname AS t FROM pg_class c
     JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'academy_id' AND NOT a.attisdropped
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' ORDER BY 1`,
  );
  return rows.map((r) => r.t);
}

/** Test cleanup as the owner: every row of `academyId`, then the academy (append-only included). */
async function dropAcademy(db: pg.Client, academyId: string): Promise<void> {
  const tables = await academyTables(db);
  await db.query('BEGIN');
  try {
    await db.query(`SET LOCAL session_replication_role = replica`);
    for (const t of tables) {
      await db.query(`DELETE FROM public.${pg.escapeIdentifier(t)} WHERE academy_id = $1`, [
        academyId,
      ]);
    }
    await db.query(`DELETE FROM academies WHERE id = $1`, [academyId]);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

describe('B39 · roles', () => {
  it('alq_app has no BYPASSRLS and cannot write academies; alq_ops bypasses RLS without login', async () => {
    const { rows } = await owner.query<{ rolname: string; flags: string }>(
      `SELECT rolname, concat_ws('|', rolsuper, rolbypassrls, rolcanlogin, rolcreaterole, rolcreatedb) AS flags
       FROM pg_roles WHERE rolname IN ('alq_app', 'alq_ops') ORDER BY 1`,
    );
    expect(rows).toEqual([
      { rolname: 'alq_app', flags: 'f|f|t|f|f' },
      { rolname: 'alq_ops', flags: 'f|t|f|f|f' },
    ]);
    const grants = await owner.query<{ p: string }>(
      `SELECT privilege_type AS p FROM information_schema.role_table_grants
       WHERE grantee = 'alq_app' AND table_name = 'academies' ORDER BY 1`,
    );
    expect(grants.rows.map((r) => r.p)).toEqual(['SELECT']);
  });
});

describe('B39 · RLS as alq_app (SET ROLE, rolled back)', () => {
  it('a dedicated deployment (one academy) needs no setting', async () => {
    await inRollback(owner, async () => {
      await site(owner, 'RL-01');
      await owner.query('SET LOCAL ROLE alq_app');
      const { rows } = await owner.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM sites WHERE code = 'RL-01'`,
      );
      expect(rows[0]?.n).toBe(1);
      const academies = await owner.query(`SELECT id FROM academies`);
      expect(academies.rows).toEqual([{ id: academyA }]);
    });
  });

  it('academy A never sees, changes or deletes rows of academy B (every table)', async () => {
    await inRollback(owner, async () => {
      const b = await newAcademy(owner, 'rls-b');
      await useAcademy(owner, b);
      const siteB = await site(owner, 'RL-02');
      const studentB = await student(owner, siteB, '76543210');
      await useAcademy(owner, academyA);
      await owner.query('SET LOCAL ROLE alq_app');

      for (const t of await academyTables(owner)) {
        const { rows } = await owner.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM public.${pg.escapeIdentifier(t)} WHERE academy_id <> $1`,
          [academyA],
        );
        expect(rows[0]?.n, `${t} shows rows of another academy`).toBe(0);
      }
      expect((await owner.query(`SELECT 1 FROM students WHERE id = $1`, [studentB])).rowCount).toBe(
        0,
      );
      expect(
        (await owner.query(`UPDATE students SET notes = 'x' WHERE id = $1`, [studentB])).rowCount,
      ).toBe(0);
      expect((await owner.query(`DELETE FROM sites WHERE id = $1`, [siteB])).rowCount).toBe(0);
      expect((await owner.query(`SELECT id FROM academies`)).rows).toEqual([{ id: academyA }]);
      // B's own academy row is visible to B only
      await useAcademy(owner, b);
      expect((await owner.query(`SELECT id FROM academies`)).rows).toEqual([{ id: b }]);
      expect((await owner.query(`SELECT 1 FROM students WHERE id = $1`, [studentB])).rowCount).toBe(
        1,
      );
    });
  });

  it('writes into another academy are rejected (WITH CHECK) and so are references to it', async () => {
    await inRollback(owner, async () => {
      const b = await newAcademy(owner, 'rls-c');
      await useAcademy(owner, b);
      const siteB = await site(owner, 'RL-03');
      await useAcademy(owner, academyA);
      await owner.query('SET LOCAL ROLE alq_app');
      await expectSqlError(
        owner,
        `INSERT INTO sites (id, academy_id, code, name, address, district, updated_at)
         VALUES (gen_random_uuid(), $1, 'RL-04', 'L', 'Av. 1', 'Lima', now())`,
        [b],
        RLS_VIOLATION,
      );
      // the parent is invisible to alq_app, the tenant guard (SECURITY DEFINER) still sees it
      await expectSqlError(
        owner,
        `INSERT INTO students (id, site_id, first_name, last_name, document_number, birth_date, enrollment_date, updated_at)
         VALUES (gen_random_uuid(), $1, 'X', 'Y', '71112223', '2015-01-01', '2026-01-05', now())`,
        [siteB],
        '23503',
      );
      await expectSqlError(
        owner,
        `INSERT INTO academies (id, slug, name, updated_at) VALUES (gen_random_uuid(), 'rls-x', 'X', now())`,
        [],
        RLS_VIOLATION,
      );
      await expectSqlError(owner, `UPDATE academies SET name = 'X'`, [], RLS_VIOLATION);
    });
  });

  it('with two academies and no app.academy_id nothing can be read (fail closed)', async () => {
    await inRollback(owner, async () => {
      await newAcademy(owner, 'rls-d');
      await owner.query('SET LOCAL ROLE alq_app');
      await expectSqlError(owner, `SELECT count(*) FROM students`, [], RLS_VIOLATION);
      await expectSqlError(owner, `SELECT id FROM academies`, [], RLS_VIOLATION);
      // the slug lookup works without a setting (deployment academy, B40: subdomain)
      const { rows } = await owner.query<{ id: string | null }>(
        `SELECT alq_academy_id('academia')::text AS id`,
      );
      expect(rows[0]?.id).toBe(academyA);
    });
  });
});

describe('B40 · slug of a dedicated installation (deploy-db.mjs)', () => {
  const slugOf = async () =>
    (await owner.query<{ slug: string }>(`SELECT slug FROM academies WHERE id = $1`, [academyA]))
      .rows[0]?.slug;

  it('the provisional slug becomes INSTANCE_ID once, and only while it is the only academy', async () => {
    await inRollback(owner, async () => {
      for (const bad of ['demo', 'a--b', 'x'.repeat(41)]) {
        await owner.query('SAVEPOINT s');
        expect(await setDeploymentSlug(owner, bad)).toBe('invalid');
        await owner.query('ROLLBACK TO SAVEPOINT s');
      }
      expect(await setDeploymentSlug(owner, 'academia-x')).toBe('set');
      expect(await slugOf()).toBe('academia-x');
      expect(await setDeploymentSlug(owner, 'academia-y')).toBe('unchanged');
      expect(await slugOf()).toBe('academia-x');
    });
    await inRollback(owner, async () => {
      await newAcademy(owner, 'rls-slug');
      expect(await setDeploymentSlug(owner, 'academia-x')).toBe('unchanged');
      expect(await slugOf()).toBe('academia');
    });
  });

  it('B42 · a new pool closes the empty academy of the migration; one with people stays', async () => {
    const read = async () =>
      (
        await owner.query(`SELECT slug, status::text AS status FROM academies WHERE id = $1`, [
          academyA,
        ])
      ).rows[0];
    await inRollback(owner, async () => {
      // As new: without the people of the other test files (no triggers: only in this rollback).
      await owner.query('SET LOCAL session_replication_role = replica');
      await owner.query('DELETE FROM students');
      await owner.query('DELETE FROM users');
      await owner.query('SET LOCAL session_replication_role = origin');
      expect(await reservePoolAcademy(owner)).toBe('set');
      expect(await read()).toEqual({ slug: 'pool-interno', status: 'DELETING' });
      expect(await reservePoolAcademy(owner)).toBe('unchanged');
      // With the first customer, a query without its academy fails instead of guessing.
      await newAcademy(owner, 'rls-first');
      await expect(owner.query(`SELECT alq_current_academy()`)).rejects.toThrow(/no academy/);
    });
    await inRollback(owner, async () => {
      await owner.query(
        `INSERT INTO users (id, username, role, password_hash, first_name, last_name, updated_at)
         VALUES (gen_random_uuid(), 'b42-persona', 'SYSTEM_ADMIN', 'x', 'B', '42', now())`,
      );
      expect(await reservePoolAcademy(owner)).toBe('unchanged');
      expect(await read()).toEqual({ slug: 'academia', status: 'ACTIVE' });
    });
  });
});

describe('B39 · the API client (AcademyPool + extension) as alq_app', () => {
  let tenant: TenantPrismaClient;
  let academyB: string;
  let siteA: string;
  let siteB: string;
  const letters = () =>
    Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join(
      '',
    );
  const code = `T${letters()}-01`;

  beforeAll(async () => {
    const leftover = await one(owner, `SELECT id FROM academies WHERE slug = 'rls-tenant-b'`);
    if (leftover) await dropAcademy(owner, leftover);
    academyB = await newAcademy(owner, 'rls-tenant-b');
    await owner.query('BEGIN');
    await useAcademy(owner, academyA);
    siteA = await site(owner, code);
    await owner.query('COMMIT');
    await owner.query('BEGIN');
    await useAcademy(owner, academyB);
    siteB = await site(owner, code); // same natural key, other academy
    await student(owner, siteB, '79998887');
    await owner.query('COMMIT');
    tenant = createTenantPrismaClient(appUrl, { poolMax: 3 });
  });

  afterAll(async () => {
    await owner.query('ROLLBACK').catch(() => undefined);
    await tenant?.client.$disconnect();
    if (academyB) await dropAcademy(owner, academyB);
    if (siteA) await owner.query(`DELETE FROM sites WHERE id = $1`, [siteA]);
  });

  it('each academy sees only its own rows: model API, findFirst by natural key, raw SQL', async () => {
    const db = tenant.client;
    const inA = await runInAcademy(academyA, () =>
      db.site.findFirst({ where: { code }, select: { id: true, academyId: true } }),
    );
    const inB = await runInAcademy(academyB, () =>
      db.site.findFirst({ where: { code }, select: { id: true, academyId: true } }),
    );
    expect(inA).toEqual({ id: siteA, academyId: academyA });
    expect(inB).toEqual({ id: siteB, academyId: academyB });
    // findUnique by id of another academy → null (extension + RLS)
    expect(
      await runInAcademy(academyA, () => db.site.findUnique({ where: { id: siteB } })),
    ).toBeNull();
    const raw = await runInAcademy(
      academyA,
      () =>
        db.$queryRaw<
          { n: number }[]
        >`SELECT count(*)::int AS n FROM sites WHERE id = ${siteB}::uuid`,
    );
    expect(raw[0]?.n).toBe(0);
    const ids = await runInAcademy(
      academyB,
      () => db.$queryRaw<{ id: string }[]>`SELECT id::text FROM academies`,
    );
    expect(ids).toEqual([{ id: academyB }]);
  });

  it('writes land in the academy of the scope; updates/deletes of another academy find nothing', async () => {
    const db = tenant.client;
    const created = await runInAcademy(academyB, () =>
      db.site.create({
        data: { code: `U${code.slice(1)}`, name: 'B2', address: 'Av. 2', district: 'Lima' },
        select: { academyId: true },
      }),
    );
    expect(created.academyId).toBe(academyB);
    const updated = await runInAcademy(academyA, () =>
      db.site.updateMany({ where: { id: siteB }, data: { name: 'hacked' } }),
    );
    expect(updated.count).toBe(0);
    await expect(
      runInAcademy(academyA, () => db.site.update({ where: { id: siteB }, data: { name: 'x' } })),
    ).rejects.toThrow();
    const deleted = await runInAcademy(academyA, () =>
      db.site.deleteMany({ where: { id: siteB } }),
    );
    expect(deleted.count).toBe(0);
    const name = await owner.query<{ name: string }>(`SELECT name FROM sites WHERE id = $1`, [
      siteB,
    ]);
    expect(name.rows[0]?.name).toBe(`Local ${code}`);
  });

  it('interactive and batch transactions keep the academy of the scope', async () => {
    const db = tenant.client;
    const seen = await runInAcademy(academyB, () =>
      db.$transaction(async (tx) => {
        const setting = await tx.$queryRaw<
          { v: string }[]
        >`SELECT current_setting('app.academy_id') AS v`;
        const sites = await tx.site.findMany({ where: { code }, select: { id: true } });
        return { setting: setting[0]?.v, sites };
      }),
    );
    expect(seen).toEqual({ setting: academyB, sites: [{ id: siteB }] });
    const [count] = await runInAcademy(academyA, () =>
      db.$transaction([db.site.count({ where: { code } })]),
    );
    expect(count).toBe(1);
  });

  it('concurrent work of two academies on a shared pool never crosses', async () => {
    const db = tenant.client;
    const rounds = Array.from({ length: 24 }, (_, i) => (i % 2 === 0 ? academyA : academyB));
    const results = await Promise.all(
      rounds.map((id) =>
        runInAcademy(id, async () => {
          const one = await db.site.findFirst({ where: { code }, select: { academyId: true } });
          const raw = await db.$queryRaw<
            { v: string }[]
          >`SELECT current_setting('app.academy_id') AS v`;
          return { want: id, got: one?.academyId, raw: raw[0]?.v };
        }),
      ),
    );
    for (const r of results) {
      expect(r.got).toBe(r.want);
      expect(r.raw).toBe(r.want);
    }
    expect(tenant.pool.stats.switches).toBeGreaterThan(0);
  });

  it('refuses academy tables without an academy; global work only reaches global tables', async () => {
    const db = tenant.client;
    await expect(db.site.findMany()).rejects.toBeInstanceOf(AcademyContextError);
    await expect(runGlobal('test', () => db.student.count())).rejects.toBeInstanceOf(
      AcademyContextError,
    );
    // plan_catalog_state is global
    await expect(runGlobal('test', () => db.planCatalogState.findMany())).resolves.toBeInstanceOf(
      Array,
    );
    // a raw query without academy: two academies exist → the database refuses (fail closed)
    await expect(
      runGlobal('test', () => db.$queryRaw`SELECT count(*) FROM students`),
    ).rejects.toThrow();
    // a where/data naming another academy is refused before any SQL
    await expect(
      runInAcademy(academyA, () => db.site.findMany({ where: { academyId: academyB } })),
    ).rejects.toBeInstanceOf(AcademyContextError);
    await expect(
      runInAcademy(academyA, () =>
        db.site.create({
          data: { academyId: academyB, code: 'VV-01', name: 'x', address: 'x', district: 'x' },
        }),
      ),
    ).rejects.toBeInstanceOf(AcademyContextError);
  });

  it('B40 · queries of two academies in the same tick never share a batch or a connection', async () => {
    // Prisma's data loader dispatches every queued findUnique / batch transaction of a tick from
    // the async context of the FIRST one: without tenant-batching.ts the second academy ran with
    // the first one's app.academy_id and got null (a valid session answered 401).
    const db = tenant.client;
    const work = (id: string, siteId: string) => [
      // same shape in both academies (Prisma would compact them into one query)
      runInAcademy(id, () => db.site.findUnique({ where: { id: siteId }, select: { id: true } })),
      // another shape (a batch of its own, dispatched in the same tick)
      runInAcademy(id, () => db.site.findUnique({ where: { id: siteId } })),
      runInAcademy(id, () =>
        db.$transaction([db.site.findFirst({ where: { id: siteId }, select: { id: true } })]),
      ).then(([row]) => row),
    ];
    for (let round = 0; round < 5; round++) {
      const pairs = [
        { id: academyA, siteId: siteA },
        { id: academyB, siteId: siteB },
      ];
      if (round % 2) pairs.reverse();
      const rows = await Promise.all(pairs.flatMap((p) => work(p.id, p.siteId)));
      expect(rows.map((r) => r?.id)).toEqual(pairs.flatMap((p) => [p.siteId, p.siteId, p.siteId]));
    }
    // the ids of the other academy stay invisible in the same tick, and one academy still batches
    const [own, foreign] = await runInAcademy(academyA, () =>
      Promise.all([
        db.site.findUnique({ where: { id: siteA }, select: { id: true } }),
        db.site.findUnique({ where: { id: siteB }, select: { id: true } }),
      ]),
    );
    expect([own?.id, foreign]).toEqual([siteA, null]);
  });
});
