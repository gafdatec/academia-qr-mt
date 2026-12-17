// B38 (ADR-0001) · schema guard + tenant rules of the database.
//
// The guard walks EVERY table of `public`, so a table that arrives later (a migration of a new
// module, or a `merge main → multitenant`) fails here until it is adapted: academy_id with its
// default, FK to academies, an index that starts with it, RLS, the tenant guard trigger with all
// its references, and no natural key that is unique across academies.
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectSqlError, inRollback, pgForTests } from './helpers.js';

/** Tables shared by every academy (no academy_id). Adding one here needs an ADR change. */
const GLOBAL_TABLES = [
  '_prisma_migrations',
  'academies',
  'plan_catalog_state',
  'trial_signups', // F41: signups without an academy yet (no grant for alq_app)
];

/** Unique keys that are global on purpose (random secrets / ids issued by GafdaTec). */
const GLOBAL_UNIQUE_KEYS = [
  'password_reset_tokens_token_hash_key', // sha256 of a random token
  'sessions_refresh_token_hash_key', // sha256 of a random token
  'subscription_licenses_license_id_key', // a license is activated in one academy only
];

let db: pg.Client;
let academyTables: string[] = [];

beforeAll(async () => {
  db = pgForTests();
  await db.connect();
  const { rows } = await db.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`,
  );
  academyTables = rows.map((r) => r.tablename).filter((t) => !GLOBAL_TABLES.includes(t));
});
afterAll(async () => {
  await db.end();
});

describe('B38 · schema guard (every academy table)', () => {
  it('finds the academy tables', () => {
    expect(academyTables.length).toBeGreaterThanOrEqual(35);
  });

  it('academy_id uuid NOT NULL DEFAULT alq_current_academy()', async () => {
    const { rows } = await db.query<{ table_name: string; ok: boolean }>(
      `SELECT c.table_name,
              (c.data_type = 'uuid' AND c.is_nullable = 'NO'
               AND c.column_default = 'alq_current_academy()') AS ok
       FROM information_schema.columns c
       WHERE c.table_schema = 'public' AND c.column_name = 'academy_id'`,
    );
    const ok = new Map(rows.map((r) => [r.table_name, r.ok]));
    const bad = academyTables.filter((t) => ok.get(t) !== true);
    expect(bad, 'tables without a proper academy_id').toEqual([]);
  });

  it('FK academy_id → academies(id), an index that starts with academy_id, RLS on', async () => {
    const { rows } = await db.query<{
      relname: string;
      fk: boolean;
      leading_index: boolean;
      rls: boolean;
    }>(
      `SELECT t.relname,
              EXISTS (
                SELECT 1 FROM pg_constraint k
                JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey)
                WHERE k.conrelid = t.oid AND k.contype = 'f'
                  AND k.confrelid = 'public.academies'::regclass
                  AND a.attname = 'academy_id' AND cardinality(k.conkey) = 1
              ) AS fk,
              EXISTS (
                SELECT 1 FROM pg_index i
                JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
                WHERE i.indrelid = t.oid AND a.attname = 'academy_id' AND i.indpred IS NULL
              ) AS leading_index,
              t.relrowsecurity AS rls
       FROM pg_class t
       JOIN pg_namespace n ON n.oid = t.relnamespace AND n.nspname = 'public'
       WHERE t.relkind = 'r' AND t.relname = ANY ($1)`,
      [academyTables],
    );
    expect(rows).toHaveLength(academyTables.length);
    const bad = rows
      .filter((r) => !(r.fk && r.leading_index && r.rls))
      .map((r) => `${r.relname} fk=${r.fk} index=${r.leading_index} rls=${r.rls}`);
    expect(bad).toEqual([]);
  });

  it('the tenant guard trigger checks every reference to another academy table', async () => {
    // Every FK column that points to an academy table must be in the trigger arguments.
    const fks = await db.query<{ child: string; col: string; parent: string }>(
      `SELECT k.conrelid::regclass::text AS child, a.attname AS col,
              k.confrelid::regclass::text AS parent
       FROM pg_constraint k
       JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
       WHERE k.contype = 'f' AND cardinality(k.conkey) = 1
         AND k.connamespace = 'public'::regnamespace
         AND k.confrelid <> 'public.academies'::regclass`,
    );
    const triggers = await db.query<{ tbl: string; args: string[] }>(
      `SELECT tg.tgrelid::regclass::text AS tbl,
              array_remove(string_to_array(encode(tg.tgargs, 'escape'), E'\\\\000'), '') AS args
       FROM pg_trigger tg
       WHERE tg.tgname = 'alq_tenant_guard' AND NOT tg.tgisinternal`,
    );
    const args = new Map(triggers.rows.map((r) => [r.tbl, r.args ?? []]));
    const missingTrigger = academyTables.filter((t) => !args.has(t));
    expect(missingTrigger, 'tables without the alq_tenant_guard trigger').toEqual([]);
    const pairs = (list: string[]) => {
      const out = new Set<string>();
      for (let i = 0; i + 1 < list.length; i += 2) out.add(`${list[i]}→${list[i + 1]}`);
      return out;
    };
    const missingRefs = fks.rows
      .filter((f) => academyTables.includes(f.child) && academyTables.includes(f.parent))
      .filter((f) => !pairs(args.get(f.child) ?? []).has(`${f.col}→${f.parent}`))
      .map((f) => `${f.child}.${f.col} → ${f.parent}`);
    expect(missingRefs, 'references the trigger does not check').toEqual([]);
  });

  it('no natural key is unique across academies', async () => {
    // A unique index is fine when it has academy_id, or a column that references an academy
    // row (the parent already belongs to one academy), or it is the uuid primary key `id`.
    const { rows } = await db.query<{ tbl: string; idx: string; ok: boolean }>(
      `SELECT i.indrelid::regclass::text AS tbl, c.relname AS idx,
              (EXISTS (
                 SELECT 1 FROM pg_attribute a
                 WHERE a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
                   AND (a.attname = 'academy_id' OR EXISTS (
                     SELECT 1 FROM pg_constraint k
                     WHERE k.conrelid = i.indrelid AND k.contype = 'f'
                       AND k.conkey = ARRAY[a.attnum]
                       AND k.confrelid <> 'public.academies'::regclass)))
               OR (i.indisprimary AND i.indnatts = 1 AND EXISTS (
                 SELECT 1 FROM pg_attribute a
                 WHERE a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
                   AND a.attname = 'id' AND a.atttypid = 'uuid'::regtype))) AS ok
       FROM pg_index i
       JOIN pg_class c ON c.oid = i.indexrelid
       JOIN pg_class t ON t.oid = i.indrelid
       WHERE i.indisunique AND t.relnamespace = 'public'::regnamespace
         AND t.relname = ANY ($1)`,
      [academyTables],
    );
    const bad = rows
      .filter((r) => !r.ok && !GLOBAL_UNIQUE_KEYS.includes(r.idx))
      .map((r) => `${r.tbl}: ${r.idx}`);
    expect(bad).toEqual([]);
  });

  it('B39: every academy table has the alq_tenant policy for alq_app (USING + WITH CHECK)', async () => {
    const { rows } = await db.query<{
      tablename: string;
      policyname: string;
      roles: string[];
      cmd: string;
      permissive: string;
      qual: string | null;
      with_check: string | null;
    }>(
      `SELECT tablename, policyname, roles::text[] AS roles, cmd, permissive, qual, with_check
       FROM pg_policies WHERE schemaname = 'public'`,
    );
    const expected = '(academy_id = ( SELECT alq_current_academy() AS alq_current_academy))';
    const ok = new Set(
      rows
        .filter(
          (r) =>
            r.policyname === 'alq_tenant' &&
            r.cmd === 'ALL' &&
            r.permissive === 'PERMISSIVE' &&
            r.roles.length === 1 &&
            r.roles[0] === 'alq_app' &&
            r.qual === expected &&
            r.with_check === expected,
        )
        .map((r) => r.tablename),
    );
    const missing = academyTables.filter((t) => !ok.has(t));
    expect(missing, 'academy tables without a proper alq_tenant policy').toEqual([]);
    // Nothing else may open an academy table: one policy per academy table, all for alq_app.
    const extra = rows
      .filter((r) => academyTables.includes(r.tablename) && r.policyname !== 'alq_tenant')
      .map((r) => `${r.tablename}.${r.policyname}`);
    expect(extra).toEqual([]);
  });
});

// -----------------------------------------------------------------------------
// Tenant rules with two academies (each test in a rolled-back transaction)
// -----------------------------------------------------------------------------

const one = async (sql: string, params: unknown[] = []): Promise<string> =>
  (await db.query<{ id: string }>(sql, params)).rows[0]?.id ?? '';

const academy = (slug: string) =>
  one(
    `INSERT INTO academies (id, slug, name, updated_at)
     VALUES (gen_random_uuid(), $1::varchar, 'Academia ' || $1::varchar, now()) RETURNING id`,
    [slug],
  );

const useAcademy = (id: string) => db.query(`SELECT set_config('app.academy_id', $1, true)`, [id]);

const site = (code: string) =>
  one(
    `INSERT INTO sites (id, code, name, address, district, updated_at)
     VALUES (gen_random_uuid(), $1, 'Local', 'Av. 1', 'Lima', now()) RETURNING id`,
    [code],
  );

const student = (siteId: string, dni: string) =>
  one(
    `INSERT INTO students (id, site_id, first_name, last_name, document_number, birth_date, enrollment_date, updated_at)
     VALUES (gen_random_uuid(), $1, 'Ana', 'Ríos', $2, '2015-01-01', '2026-01-05', now()) RETURNING id`,
    [siteId, dni],
  );

describe('B38 · tenant rules', () => {
  it('a dedicated deployment has exactly one academy and needs no setting', async () => {
    const { rows } = await db.query<{ n: number; current: boolean }>(
      `SELECT count(*)::int AS n, bool_and(id = alq_current_academy()) AS current FROM academies`,
    );
    expect(rows[0]).toEqual({ n: 1, current: true });
  });

  it('with two academies, writing without app.academy_id fails (no guessed academy)', async () => {
    await inRollback(db, async () => {
      await academy('academia-b');
      await expectSqlError(db, `SELECT alq_current_academy()`, [], '42501');
      await expectSqlError(
        db,
        `INSERT INTO sites (id, code, name, address, district, updated_at)
         VALUES (gen_random_uuid(), 'XX-01', 'L', 'Av. 1', 'Lima', now())`,
        [],
        '42501',
      );
    });
  });

  it('a new academy gets its trial clock and WhatsApp settings; slugs are checked', async () => {
    await inRollback(db, async () => {
      const b = await academy('academia-b');
      const rows = await db.query(
        `SELECT (SELECT count(*)::int FROM subscription_state WHERE academy_id = $1) AS state,
                (SELECT count(*)::int FROM whatsapp_settings WHERE academy_id = $1) AS whatsapp`,
        [b],
      );
      expect(rows.rows[0]).toEqual({ state: 1, whatsapp: 1 });
      await expectSqlError(
        db,
        `INSERT INTO academies (id, slug, name, updated_at) VALUES (gen_random_uuid(), 'www', 'Otra', now())`,
        [],
        '23514',
      );
      await expectSqlError(
        db,
        `INSERT INTO academies (id, slug, name, updated_at) VALUES (gen_random_uuid(), 'Mala', 'Otra', now())`,
        [],
        '23514',
      );
      await expectSqlError(
        db,
        `INSERT INTO academies (id, slug, name, updated_at) VALUES (gen_random_uuid(), 'a--b', 'Otra', now())`,
        [],
        '23514',
      );
      await expectSqlError(
        db,
        `INSERT INTO academies (id, slug, name, updated_at) VALUES (gen_random_uuid(), 'academia-b', 'Otra', now())`,
        [],
        '23505',
      );
      await expectSqlError(
        db,
        `UPDATE academies SET primary_color = 'red' WHERE id = $1`,
        [b],
        '23514',
      );
    });
  });

  it('natural keys are unique per academy, not across academies', async () => {
    await inRollback(db, async () => {
      const a = await one(`SELECT id FROM academies WHERE slug = 'academia'`);
      const b = await academy('academia-b');
      await useAcademy(a);
      const siteA = await site('TT-01');
      await student(siteA, '71234567');
      await useAcademy(b);
      const siteB = await site('TT-01'); // same code, other academy
      await student(siteB, '71234567'); // same DNI, other academy
      const owner = await db.query<{ academy_id: string }>(
        `SELECT academy_id FROM sites WHERE id = $1`,
        [siteB],
      );
      expect(owner.rows[0]?.academy_id).toBe(b);
      await expectSqlError(
        db,
        `INSERT INTO sites (id, code, name, address, district, updated_at)
         VALUES (gen_random_uuid(), 'TT-01', 'L', 'Av. 1', 'Lima', now())`,
        [],
        '23505',
      );
    });
  });

  it('a row cannot reference a row of another academy, nor move to another academy', async () => {
    await inRollback(db, async () => {
      const a = await one(`SELECT id FROM academies WHERE slug = 'academia'`);
      const b = await academy('academia-b');
      await useAcademy(a);
      const siteA = await site('TT-02');
      const studentA = await student(siteA, '72345678');
      await useAcademy(b);
      // INSERT in academy B pointing to the site of academy A
      await expectSqlError(
        db,
        `INSERT INTO students (id, site_id, first_name, last_name, document_number, birth_date, enrollment_date, updated_at)
         VALUES (gen_random_uuid(), $1, 'X', 'Y', '73456789', '2015-01-01', '2026-01-05', now())`,
        [siteA],
        '23503',
      );
      // UPDATE that moves a reference to the other academy
      const siteB = await site('TT-02');
      const studentB = await student(siteB, '74567890');
      await expectSqlError(
        db,
        `UPDATE students SET site_id = $1 WHERE id = $2`,
        [siteA, studentB],
        '23503',
      );
      // academy_id never changes
      await expectSqlError(
        db,
        `UPDATE students SET academy_id = $1 WHERE id = $2`,
        [b, studentA],
        '23514',
      );
      // an academy with rows cannot be deleted (B41: export, then delete in order).
      // ON DELETE RESTRICT: PostgreSQL 18 raises 23001 (restrict_violation), older ones 23503.
      const code = await db.query('SAVEPOINT del').then(() =>
        db.query(`DELETE FROM academies WHERE id = $1`, [a]).then(
          () => 'none',
          (e: { code?: string }) => e.code ?? 'unknown',
        ),
      );
      await db.query('ROLLBACK TO SAVEPOINT del');
      expect(['23001', '23503']).toContain(code);
    });
  });
});
