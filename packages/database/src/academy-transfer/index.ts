// B41 (ADR-0001 §6) · export, import and delete ONE academy. Used by scripts/academy.mjs with the
// database owner or alq_ops (BYPASSRLS); never with alq_app. Photos live in the bucket: the
// caller copies or removes the prefix `academies/<id>/` (docs/modules/b41-academy-services.md).
import { createHash } from 'node:crypto';
import {
  type AcademyFileInfo,
  FILE_KIND,
  FILE_VERSION,
  type FileHeader,
  fileRows,
  rowLine,
  verifyAcademyFile,
  writeAcademyFile,
} from './file.js';
import {
  type AcademyTable,
  AcademyTransferError,
  academyTables,
  type Db,
  digestTable,
  NOT_EXPORTED,
  schemaFingerprint,
  type TableDigest,
  tableRows,
} from './tables.js';

export { parseFileKey } from './cipher.js';
export { type AcademyFileInfo, verifyAcademyFile } from './file.js';
export { AcademyTransferError } from './tables.js';

const INSERT_BATCH = 200;

/** Bucket prefix of the photos (and later the logo) of an academy. */
export const academyFilesPrefix = (academyId: string) => `academies/${academyId}/`;

async function transaction<T>(db: Db, begin: string, fn: () => Promise<T>): Promise<T> {
  await db.query(begin);
  try {
    // Dates are written the same way whatever the settings of the server or the client.
    await db.query(`SET LOCAL timezone = 'UTC'`);
    await db.query(`SET LOCAL datestyle = 'ISO, YMD'`);
    await db.query('SET LOCAL extra_float_digits = 1');
    const result = await fn();
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

/**
 * The API role is filtered by RLS: it would export or delete "everything" it sees, not all. The
 * exception (PB14): the only academy it sees is exactly the one asked for.
 */
async function assertPrivileged(db: Db, scopedTo: string | null = null): Promise<void> {
  const { rows } = await db.query<{ ok: boolean }>(
    `SELECT rolsuper OR rolbypassrls OR pg_has_role(current_user, (
       SELECT relowner FROM pg_class WHERE oid = 'public.academies'::regclass), 'MEMBER')
       OR coalesce(current_setting('app.academy_id', true), '') = $1 AS ok
     FROM pg_roles WHERE rolname = current_user`,
    [scopedTo],
  );
  if (!rows[0]?.ok) {
    throw new AcademyTransferError('ROLE', 'connect as alq_ops or the database owner');
  }
}

interface AcademyRow {
  id: string;
  slug: string;
  status: string;
  row: string;
}

async function findAcademy(db: Db, slug: string, lock = ''): Promise<AcademyRow> {
  const { rows } = await db.query<AcademyRow>(
    `SELECT id::text AS id, slug, status::text AS status, to_jsonb(a)::text AS row
     FROM public.academies a WHERE slug = $1 ${lock}`,
    [slug],
  );
  if (!rows[0]) throw new AcademyTransferError('NOT_FOUND', `no academy "${slug}"`);
  return rows[0];
}

export interface ExportOptions {
  slug: string;
  path: string;
  /** Copy without password hashes (to hand over); it cannot be imported. */
  redact?: boolean;
  /** Dedicated installation: public key of its QR codes, so the pool keeps accepting them. */
  qrPublicKey?: string | null;
  /** B42: encrypts the file (`parseFileKey`). */
  key?: Buffer | null;
}

/** One consistent snapshot (REPEATABLE READ, read only) of an academy into a file. */
export async function exportAcademy(db: Db, options: ExportOptions): Promise<AcademyFileInfo> {
  return transaction(db, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', async () => {
    const found = await findAcademy(db, options.slug);
    await assertPrivileged(db, found.id);
    const academy = options.qrPublicKey
      ? JSON.stringify({ ...JSON.parse(found.row), qr_legacy_public_key: options.qrPublicKey })
      : found.row;
    const header: FileHeader = {
      kind: FILE_KIND,
      version: FILE_VERSION,
      exportedAt: new Date().toISOString(),
      schema: await schemaFingerprint(db),
      redacted: options.redact === true,
      academyId: found.id,
      slug: found.slug,
      academy,
    };
    const tables = (await academyTables(db)).filter((t) => !NOT_EXPORTED.has(t.name));
    const digests: Record<string, TableDigest> = {};
    async function* lines() {
      yield JSON.stringify(header);
      for (const table of tables) {
        const hash = createHash('sha256');
        let rows = 0;
        for await (const batch of tableRows(db, table, found.id, header.redacted)) {
          for (const row of batch) {
            hash.update(row).update('\n');
            yield rowLine(table.name, row);
          }
          rows += batch.length;
        }
        digests[table.name] = { rows, sha256: hash.digest('hex') };
      }
    }
    const trailer = await writeAcademyFile(options.path, lines(), () => digests, options.key);
    return { header, trailer };
  });
}

export interface ImportOptions {
  path: string;
  /** New subdomain / commercial name (a dedicated installation may have a provisional one). */
  slug?: string;
  name?: string;
  /** Key of an encrypted file. */
  key?: Buffer | null;
}

export interface ImportResult {
  academyId: string;
  slug: string;
  rows: number;
  tables: Record<string, number>;
}

/**
 * Creates the academy of a file with the same ids, in one transaction. It refuses a damaged or
 * redacted file, another database structure and an academy that already exists, and before the
 * commit it reads everything back: each table must hash exactly like in the file.
 */
export async function importAcademy(db: Db, options: ImportOptions): Promise<ImportResult> {
  const key = options.key ?? null;
  const { header, trailer } = await verifyAcademyFile(options.path, key);
  if (header.redacted) {
    throw new AcademyTransferError('REDACTED', 'a copy without credentials cannot be imported');
  }
  await assertPrivileged(db);
  return transaction(db, 'BEGIN', async () => {
    if ((await schemaFingerprint(db)) !== header.schema) {
      throw new AcademyTransferError(
        'SCHEMA',
        'the file comes from another database version: run the same migrations on both sides',
      );
    }
    const tables = (await academyTables(db)).filter((t) => !NOT_EXPORTED.has(t.name));
    const known = new Set(tables.map((t) => t.name));
    for (const table of Object.keys(trailer.tables)) {
      if (!known.has(table)) throw new AcademyTransferError('SCHEMA', `unknown table ${table}`);
    }
    const exists = await db.query(`SELECT 1 FROM public.academies WHERE id = $1 OR slug = $2`, [
      header.academyId,
      options.slug ?? header.slug,
    ]);
    if (exists.rows.length > 0) {
      throw new AcademyTransferError('EXISTS', 'the academy or its subdomain already exists');
    }
    const { rows: created } = await db.query<{ id: string; slug: string }>(
      `INSERT INTO public.academies
       SELECT * FROM jsonb_populate_record(NULL::public.academies, $1::jsonb || $2::jsonb)
       RETURNING id::text AS id, slug`,
      [header.academy, JSON.stringify(academyOverrides(header, options))],
    );
    const academy = created[0];
    if (academy?.id !== header.academyId) {
      throw new AcademyTransferError('FILE_DAMAGED', 'the academy row does not match the header');
    }
    // The trigger of `academies` created these two; the file brings the real ones.
    for (const table of ['subscription_state', 'whatsapp_settings']) {
      await db.query(`DELETE FROM public.${table} WHERE academy_id = $1`, [academy.id]);
    }
    await insertRows(db, options.path, known, key);
    const counts: Record<string, number> = {};
    for (const table of tables) {
      const digest = await digestTable(db, table, academy.id);
      const expected = trailer.tables[table.name];
      if (
        digest.rows !== (expected?.rows ?? 0) ||
        (expected && digest.sha256 !== expected.sha256)
      ) {
        throw new AcademyTransferError(
          'MISMATCH',
          `${table.name} is not the same after the import`,
        );
      }
      counts[table.name] = digest.rows;
    }
    await planFromLicense(db, academy.id);
    // The deferred checks (payment plans) run now, inside the error handling.
    await db.query('SET CONSTRAINTS ALL IMMEDIATE');
    const rows = Object.values(counts).reduce((sum, n) => sum + n, 0);
    return { academyId: academy.id, slug: academy.slug, rows, tables: counts };
  });
}

function academyOverrides(header: FileHeader, options: ImportOptions): Record<string, unknown> {
  const source = JSON.parse(header.academy) as { status?: string };
  return {
    ...(options.slug ? { slug: options.slug } : {}),
    ...(options.name ? { name: options.name } : {}),
    // An academy exported before its deletion comes back usable (its dates still rule the plan).
    ...(source.status === 'DELETING' ? { status: 'ACTIVE', suspended_at: null } : {}),
  };
}

async function insertRows(
  db: Db,
  path: string,
  known: ReadonlySet<string>,
  key: Buffer | null,
): Promise<void> {
  let table = '';
  let batch: string[] = [];
  const flush = async () => {
    if (batch.length === 0) return;
    // `table` was checked against the catalog of this database; rows travel as a parameter.
    await db.query(
      `INSERT INTO public."${table}"
       SELECT * FROM jsonb_populate_recordset(NULL::public."${table}", $1::jsonb)`,
      [`[${batch.join(',')}]`],
    );
    batch = [];
  };
  for await (const item of fileRows(path, key)) {
    if (item.table !== table || batch.length >= INSERT_BATCH) await flush();
    if (!known.has(item.table)) throw new AcademyTransferError('SCHEMA', 'unknown table');
    table = item.table;
    batch.push(item.row);
  }
  await flush();
}

/**
 * A dedicated installation keeps its plan in an ALQL1 license; a pool reads it from `academies`.
 * Without a plan there, the newest license fills it (a dedicated installation ignores it).
 */
async function planFromLicense(db: Db, academyId: string): Promise<void> {
  await db.query(
    `UPDATE public.academies a
        SET plan = l.plan, student_limit = l.student_limit, paid_until = l.paid_until,
            trial_ends_at = coalesce(a.trial_ends_at, l.first_activated_at),
            updated_at = now()
       FROM (SELECT plan, student_limit, paid_until,
                    min(activated_at) OVER () AS first_activated_at
               FROM public.subscription_licenses WHERE academy_id = $1
              ORDER BY issued_at DESC, activated_at DESC LIMIT 1) l
      WHERE a.id = $1 AND a.plan IS NULL`,
    [academyId],
  );
}

/** Step 1 of a deletion: the academy stops answering (404 within a minute) and has no jobs. */
export async function markDeleting(db: Db, slug: string): Promise<{ academyId: string }> {
  await assertPrivileged(db);
  return transaction(db, 'BEGIN', async () => {
    const found = await findAcademy(db, slug, 'FOR UPDATE');
    await db.query(
      `UPDATE public.academies SET status = 'DELETING', suspended_at = NULL, updated_at = now()
       WHERE id = $1`,
      [found.id],
    );
    return { academyId: found.id };
  });
}

export interface DeleteOptions {
  slug: string;
  /** File of this academy, or null to delete without a copy (a trial that was never paid). */
  exportPath: string | null;
  /** Key of an encrypted file. */
  key?: Buffer | null;
}

export interface DeleteResult {
  academyId: string;
  rows: number;
  /** Still to remove from the bucket. */
  filesPrefix: string;
}

async function assertSameCopy(
  db: Db,
  academyId: string,
  tables: readonly AcademyTable[],
  copy: Readonly<Record<string, TableDigest>>,
): Promise<void> {
  for (const table of tables.filter((t) => !NOT_EXPORTED.has(t.name))) {
    const digest = await digestTable(db, table, academyId);
    if (digest.sha256 !== copy[table.name]?.sha256) {
      throw new AcademyTransferError('MISMATCH', `${table.name} changed: export again`);
    }
  }
}

export interface ScopedDeleteOptions {
  academyId: string;
  slug: string;
  /** Trailer of the copy the Panel keeps, or null to delete without one. */
  copy: Readonly<Record<string, TableDigest>> | null;
  /** Removes the files. Runs before the commit: if it fails, no row is deleted either. */
  removeFiles: () => Promise<void>;
}

/**
 * PB14 · {@link deleteAcademy} for the API: `db` is a connection of alq_app in the scope of that
 * academy. RLS lets it read the rows to compare them with the copy; the deletion itself is
 * `alq_provision_purge` (SECURITY DEFINER), which checks the mark and the tables again.
 */
export async function deleteScopedAcademy(db: Db, options: ScopedDeleteOptions): Promise<number> {
  return transaction(db, 'BEGIN', async () => {
    const { rows } = await db.query<{ slug: string; status: string }>(
      'SELECT slug, status FROM public.alq_provision_lock($1)',
      [options.academyId],
    );
    const found = rows[0];
    if (found?.slug !== options.slug) throw new AcademyTransferError('NOT_FOUND', 'no academy');
    if (found.status !== 'DELETING') {
      throw new AcademyTransferError('NOT_MARKED', 'mark the academy as DELETING first');
    }
    await assertPrivileged(db, options.academyId);
    const tables = await academyTables(db);
    if (options.copy) await assertSameCopy(db, options.academyId, tables, options.copy);
    const purged = await db.query<{ rows: string }>(
      'SELECT public.alq_provision_purge($1, $2::text[]) AS rows',
      [options.academyId, tables.map((t) => t.name).reverse()],
    );
    await options.removeFiles();
    return Number(purged.rows[0]?.rows ?? 0);
  });
}

/**
 * Step 2: deletes every row of an academy marked DELETING, children first, and the academy. With
 * a file, every table must hash exactly like in it (nothing changed after the copy). One
 * transaction, with the academy row locked: nothing can be written meanwhile.
 */
export async function deleteAcademy(db: Db, options: DeleteOptions): Promise<DeleteResult> {
  const file = options.exportPath ? await verifyAcademyFile(options.exportPath, options.key) : null;
  if (file?.header.redacted) {
    throw new AcademyTransferError('REDACTED', 'a copy without credentials is not a backup');
  }
  await assertPrivileged(db);
  return transaction(db, 'BEGIN', async () => {
    const found = await findAcademy(db, options.slug, 'FOR UPDATE');
    if (found.status !== 'DELETING') {
      throw new AcademyTransferError('NOT_MARKED', 'mark the academy as DELETING first');
    }
    const tables = await academyTables(db);
    if (file) {
      if (file.header.academyId !== found.id) {
        throw new AcademyTransferError('OTHER_ACADEMY', 'the file belongs to another academy');
      }
      await assertSameCopy(db, found.id, tables, file.trailer.tables);
    }
    await db.query(`SELECT set_config('alq.academy_purge', $1, true)`, [found.id]);
    let rows = 0;
    for (const table of [...tables].reverse()) {
      const result = await db.query(`DELETE FROM public."${table.name}" WHERE academy_id = $1`, [
        found.id,
      ]);
      rows += result.rowCount ?? 0;
    }
    await db.query(`DELETE FROM public.academies WHERE id = $1`, [found.id]);
    return { academyId: found.id, rows, filesPrefix: academyFilesPrefix(found.id) };
  });
}
