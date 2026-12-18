// B41 · one academy: export, import and delete (operator's tool; the Panel gets its API in PB14).
// Connects with OPS_DATABASE_URL (alq_ops) or DIRECT_URL (database owner). Prints counts and ids
// only, never personal data. The file holds personal data of minors and password hashes: it is
// encrypted with ACADEMY_FILE_KEY (B42; `keygen` makes one) and deleted when the work is done. Photos are copied apart (the tool says which
// prefix): docs/modules/b41-academy-services.md.
//
//   node scripts/academy.mjs keygen
//   node scripts/academy.mjs list
//   node scripts/academy.mjs export --slug <slug> --file <path> [--redact] [--plain]
//   node scripts/academy.mjs verify --file <path>
//   node scripts/academy.mjs import --file <path> [--slug <new>] [--name "<commercial name>"]
//   node scripts/academy.mjs mark-deleting --slug <slug> --confirm <slug>
//   node scripts/academy.mjs delete --slug <slug> --confirm <slug> (--file <path> | --without-copy)
import { createPrivateKey, createPublicKey, randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import pg from 'pg';
import {
  academyFilesPrefix,
  deleteAcademy,
  exportAcademy,
  importAcademy,
  markDeleting,
  parseFileKey,
  verifyAcademyFile,
} from '../dist/academy-transfer/index.js';

const env = process.env;

function fail(message) {
  console.error(`academy: FAILED - ${message}`);
  process.exit(1);
}

function need(values, ...names) {
  for (const name of names) if (!values[name]) fail(`--${name} is required`);
}

/** Public key of this installation's ALQR1 codes (dedicated): the pool keeps accepting them. */
function qrPublicKey() {
  const seed = env.QR_SIGNING_PRIVATE_KEY;
  if (!seed || env.TENANCY_MODE === 'pool') return null;
  const raw = Buffer.from(seed, 'base64url');
  if (raw.length !== 32) fail('QR_SIGNING_PRIVATE_KEY must be 32 bytes in base64url');
  const key = createPrivateKey({
    key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), raw]),
    format: 'der',
    type: 'pkcs8',
  });
  return createPublicKey(key)
    .export({ format: 'der', type: 'spki' })
    .subarray(-32)
    .toString('base64url');
}

/** Key of the encrypted files; null when the environment has none. */
const fileKey = () => (env.ACADEMY_FILE_KEY ? parseFileKey(env.ACADEMY_FILE_KEY) : null);

const total = (tables) => Object.values(tables).reduce((sum, t) => sum + t.rows, 0);

const commands = {
  async keygen() {
    return { ACADEMY_FILE_KEY: randomBytes(32).toString('base64url') };
  },
  async list(db) {
    const { rows } = await db.query(
      `SELECT slug, id::text AS id, status::text AS status, plan::text AS plan, paid_until::text AS paid_until
       FROM public.academies ORDER BY slug`,
    );
    return { academies: rows };
  },
  async export(db, v) {
    need(v, 'slug', 'file');
    const encryption = v.plain ? null : fileKey();
    if (!encryption && !v.plain) {
      fail('ACADEMY_FILE_KEY is not set (academy.mjs keygen), or use --plain on purpose');
    }
    const key = qrPublicKey();
    const { header, trailer } = await exportAcademy(db, {
      slug: v.slug,
      path: v.file,
      redact: v.redact,
      qrPublicKey: key,
      key: encryption,
    });
    return {
      academyId: header.academyId,
      rows: total(trailer.tables),
      encrypted: encryption !== null,
      redacted: header.redacted,
      qrPublicKey: key ? 'included' : 'not included',
      copyPhotosTo: academyFilesPrefix(header.academyId),
    };
  },
  async verify(_db, v) {
    need(v, 'file');
    const { header, trailer } = await verifyAcademyFile(v.file, fileKey());
    return {
      academyId: header.academyId,
      slug: header.slug,
      exportedAt: header.exportedAt,
      redacted: header.redacted,
      rows: total(trailer.tables),
    };
  },
  async import(db, v) {
    need(v, 'file');
    const result = await importAcademy(db, {
      path: v.file,
      slug: v.slug,
      name: v.name,
      key: fileKey(),
    });
    return { ...result, photosExpectedAt: academyFilesPrefix(result.academyId) };
  },
  async 'mark-deleting'(db, v) {
    need(v, 'slug', 'confirm');
    if (v.confirm !== v.slug) fail('--confirm must repeat the slug');
    return markDeleting(db, v.slug);
  },
  async delete(db, v) {
    need(v, 'slug', 'confirm');
    if (v.confirm !== v.slug) fail('--confirm must repeat the slug');
    if (Boolean(v.file) === Boolean(v['without-copy'])) {
      fail('use --file <export of this academy> or --without-copy');
    }
    return deleteAcademy(db, { slug: v.slug, exportPath: v.file ?? null, key: fileKey() });
  },
};

const [name = '', ...rest] = process.argv.slice(2);
const command = Object.hasOwn(commands, name) ? commands[name] : undefined;
if (!command) fail(`commands: ${Object.keys(commands).join(', ')}`);
let values;
try {
  ({ values } = parseArgs({
    args: rest,
    options: {
      slug: { type: 'string' },
      file: { type: 'string' },
      name: { type: 'string' },
      confirm: { type: 'string' },
      redact: { type: 'boolean', default: false },
      plain: { type: 'boolean', default: false },
      'without-copy': { type: 'boolean', default: false },
    },
  }));
} catch (error) {
  fail(error.message);
}

const url = env.OPS_DATABASE_URL || env.DIRECT_URL;
const client = ['verify', 'keygen'].includes(name)
  ? null
  : new pg.Client({ connectionString: url });
if (client && !url) fail('OPS_DATABASE_URL or DIRECT_URL is not set');
try {
  await client?.connect();
  console.log(JSON.stringify({ command: name, ...(await command(client, values)) }, null, 2));
} catch (error) {
  // `detail` of a PostgreSQL error can quote a row: only the message and the code are printed.
  fail(`${error.code ? `${error.code}: ` : ''}${error.message}`);
} finally {
  await client?.end().catch(() => undefined);
}
