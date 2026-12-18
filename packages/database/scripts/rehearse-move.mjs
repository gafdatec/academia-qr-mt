// B42 · rehearsal of moving a dedicated installation to a pool, with real data and without
// touching it: exports the academy (encrypted), imports it into a throwaway database that already
// has another academy, checks that every table is identical and deletes everything it made.
//
//   DIRECT_URL=<database of the dedicated installation, LOCAL> node scripts/rehearse-move.mjs [--slug <slug>]
//
// LOCAL databases only: for an installation on Railway restore its backup on the PC first
// (docs/deploy/mover-a-pool.md). Prints counts only, never personal data.
import { randomBytes } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import pg from 'pg';
import {
  deleteAcademy,
  exportAcademy,
  importAcademy,
  markDeleting,
} from '../dist/academy-transfer/index.js';

const MIGRATIONS = join(import.meta.dirname, '../prisma/migrations');
const { values } = parseArgs({ options: { slug: { type: 'string' } } });
const source = process.env.DIRECT_URL ?? '';

function fail(message) {
  console.error(`rehearse-move: FAILED - ${message}`);
  process.exit(1);
}
if (!URL.canParse(source)) fail('DIRECT_URL is not set');
const from = new URL(source);
if (!['localhost', '127.0.0.1', '[::1]'].includes(from.hostname)) {
  fail('only a local database: restore the backup on this PC first');
}
const target = new URL(source);
const name = `${from.pathname.slice(1)}_ensayo`.slice(-63);
target.pathname = `/${name}`;

const connect = async (url) => {
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  return client;
};
const id = pg.escapeIdentifier(name);
const dir = await mkdtemp(join(tmpdir(), 'alq-ensayo-'));
const open = [];
let problem = null;
try {
  const db = await connect(from);
  open.push(db);
  const { rows } = await db.query('SELECT slug, name FROM public.academies ORDER BY created_at');
  const academy = values.slug ? rows.find((r) => r.slug === values.slug) : rows[0];
  if (!academy || (rows.length > 1 && !values.slug))
    throw new Error('choose the academy with --slug');

  await db.query(`DROP DATABASE IF EXISTS ${id} WITH (FORCE)`);
  await db.query(`CREATE DATABASE ${id}`);
  const pool = await connect(target);
  open.push(pool);
  const dirs = (await readdir(MIGRATIONS, { withFileTypes: true })).filter((d) => d.isDirectory());
  for (const d of dirs.map((x) => x.name).sort()) {
    await pool.query(await readFile(join(MIGRATIONS, d, 'migration.sql'), 'utf8'));
  }
  // The academy the migrations create plays the neighbour: the pool is never empty.
  await pool.query(`UPDATE public.academies SET slug = 'vecina-del-ensayo', name = 'Vecina'`);

  const path = join(dir, 'academy.enc');
  const key = randomBytes(32);
  const started = Date.now();
  const { header, trailer } = await exportAcademy(db, { slug: academy.slug, path, key });
  const exported = Date.now();
  const slug = /^(academia|vecina-del-ensayo)$/.test(academy.slug) ? 'ensayo' : academy.slug;
  const result = await importAcademy(pool, { path, key, slug, name: academy.name });
  const imported = Date.now();
  // The return trip: delete it from the pool comparing with the same file.
  // The plan filled from the license is in `academies`, not in the tables of the file.
  await markDeleting(pool, slug);
  const gone = await deleteAcademy(pool, { slug, exportPath: path, key });
  const left = await pool.query('SELECT count(*)::int AS n FROM public.academies');
  if (left.rows[0].n !== 1) throw new Error('the neighbour is not alone after the deletion');
  console.log(
    JSON.stringify(
      {
        academyId: header.academyId,
        tables: Object.keys(trailer.tables).length,
        rows: result.rows,
        deletedRows: gone.rows,
        fileKb: Math.ceil((await stat(path)).size / 1024),
        exportSeconds: (exported - started) / 1000,
        importSeconds: (imported - exported) / 1000,
      },
      null,
      2,
    ),
  );
} catch (error) {
  problem = `${error.code ? `${error.code}: ` : ''}${error.message}`;
} finally {
  await open[1]?.end().catch(() => undefined);
  await open[0]?.query(`DROP DATABASE IF EXISTS ${id} WITH (FORCE)`).catch(() => undefined);
  await open[0]?.end().catch(() => undefined);
  await rm(dir, { recursive: true, force: true });
}
if (problem) fail(problem);
console.log('rehearse-move: OK - every table identical; the throwaway database and file are gone');
