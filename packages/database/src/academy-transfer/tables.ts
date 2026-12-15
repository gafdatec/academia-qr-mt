// B41 · the tables of one academy, read from the catalog of the connected database (never a
// hand-written list: a table that arrives from `main` is exported, imported and deleted too).
import { createHash } from 'node:crypto';
import pg from 'pg';

export type Db = Pick<pg.ClientBase, 'query'>;

export interface AcademyTable {
  name: string;
  /** Primary key columns: the stable order of the rows in a file. */
  key: string[];
}

/** Never leave the database: live credentials and the state of this deployment's scheduler. */
export const NOT_EXPORTED: ReadonlySet<string> = new Set([
  'sessions',
  'password_reset_tokens',
  'academy_jobs',
]);

/** One error type with a stable code, so the CLI (and the Panel) can tell the cases apart. */
export class AcademyTransferError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AcademyTransferError';
  }
}

/** Academy tables with parents before children (FK order). Deleting uses the reverse. */
export async function academyTables(db: Db): Promise<AcademyTable[]> {
  const { rows: tables } = await db.query<{ name: string; key: string[] }>(
    `SELECT c.relname AS name,
            ARRAY(SELECT a.attname::text FROM unnest(i.indkey) WITH ORDINALITY k(n, o)
                  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.n ORDER BY k.o) AS key
     FROM pg_class c
     JOIN pg_attribute t ON t.attrelid = c.oid AND t.attname = 'academy_id' AND NOT t.attisdropped
     JOIN pg_index i ON i.indrelid = c.oid AND i.indisprimary
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
     ORDER BY c.relname`,
  );
  const { rows: links } = await db.query<{ child: string; parent: string }>(
    `SELECT DISTINCT ch.relname AS child, pa.relname AS parent
     FROM pg_constraint k
     JOIN pg_class ch ON ch.oid = k.conrelid
     JOIN pg_class pa ON pa.oid = k.confrelid
     WHERE k.contype = 'f' AND k.connamespace = 'public'::regnamespace AND ch.oid <> pa.oid`,
  );
  const names = new Set(tables.map((t) => t.name));
  const waiting = new Map(
    tables.map((t) => [
      t.name,
      new Set(links.filter((l) => l.child === t.name && names.has(l.parent)).map((l) => l.parent)),
    ]),
  );
  const sorted: AcademyTable[] = [];
  while (waiting.size > 0) {
    const ready = tables.filter((t) => waiting.get(t.name)?.size === 0);
    if (ready.length === 0) {
      throw new AcademyTransferError('TABLE_CYCLE', `tables in a cycle: ${[...waiting.keys()]}`);
    }
    for (const table of ready) {
      sorted.push(table);
      waiting.delete(table.name);
    }
    for (const parents of waiting.values()) for (const t of ready) parents.delete(t.name);
  }
  return sorted;
}

/**
 * Columns and types of the academy tables as one hash. A file only enters a database with the
 * same structure (same migrations), so a column can never be lost in silence.
 */
export async function schemaFingerprint(db: Db): Promise<string> {
  const { rows } = await db.query<{ line: string }>(
    `SELECT c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod)
            || ':' || a.attnotnull AS line
     FROM pg_class c
     JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
       AND (c.relname = 'academies' OR EXISTS (
         SELECT 1 FROM pg_attribute t
         WHERE t.attrelid = c.oid AND t.attname = 'academy_id' AND NOT t.attisdropped))`,
  );
  const lines = rows.map((r) => r.line).sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex');
}

/** What changes on the way out (idempotent: an imported academy exports the same rows). */
const PATCHES: Readonly<Record<string, string>> = {
  // Photos before B41 (`students/…`) move under the academy's prefix.
  students: `CASE WHEN t.photo_path LIKE 'students/%'
    THEN jsonb_build_object('photo_path', 'academies/' || t.academy_id || '/' || t.photo_path)
    ELSE '{}'::jsonb END`,
  // A queued email must not leave twice (old and new deployment); reset links are credentials.
  email_outbox: `jsonb_build_object('payload', t.payload - 'resetUrl')
    || CASE WHEN t.status IN ('PENDING', 'PROCESSING')
       THEN jsonb_build_object('status', 'CANCELLED', 'last_error', 'ACADEMY_MOVED')
       ELSE '{}'::jsonb END`,
};
/** Extra changes of a copy without credentials (it can be read, never imported). */
const REDACTIONS: Readonly<Record<string, string>> = {
  users: `jsonb_build_object('password_hash', '')`,
};

const FETCH = 500;

/**
 * Rows of one table as canonical jsonb text (numbers and dates exactly as PostgreSQL writes
 * them: money never goes through a JS number), in primary key order, in batches.
 */
export async function* tableRows(
  db: Db,
  table: AcademyTable,
  academyId: string,
  redact = false,
): AsyncGenerator<string[]> {
  const name = pg.escapeIdentifier(table.name);
  const order = table.key.map((k) => `t.${pg.escapeIdentifier(k)}`).join(', ');
  const patches = [PATCHES[table.name], redact ? REDACTIONS[table.name] : undefined]
    .filter(Boolean)
    .map((p) => ` || (${p})`)
    .join('');
  await db.query(
    `DECLARE alq_rows NO SCROLL CURSOR FOR
     SELECT (to_jsonb(t)${patches})::text AS r FROM public.${name} t
     WHERE t.academy_id = ${pg.escapeLiteral(academyId)}::uuid ORDER BY ${order}`,
  );
  try {
    for (;;) {
      const { rows } = await db.query<{ r: string }>(`FETCH ${FETCH} FROM alq_rows`);
      if (rows.length === 0) return;
      yield rows.map((row) => row.r);
      if (rows.length < FETCH) return;
    }
  } finally {
    // After a failed statement the transaction is over and so is the cursor.
    await db.query('CLOSE alq_rows').catch(() => undefined);
  }
}

export interface TableDigest {
  rows: number;
  sha256: string;
}

/** Count and hash of a table of the academy: proves that a file and the database agree. */
export async function digestTable(
  db: Db,
  table: AcademyTable,
  academyId: string,
): Promise<TableDigest> {
  const hash = createHash('sha256');
  let count = 0;
  for await (const batch of tableRows(db, table, academyId)) {
    for (const row of batch) hash.update(row).update('\n');
    count += batch.length;
  }
  return { rows: count, sha256: hash.digest('hex') };
}
