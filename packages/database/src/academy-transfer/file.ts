// B41 · file of one academy: gzip of text lines.
//   1            {"kind":"acadexy.academy","version":1,"schema":…,"academy":{…}}
//   2 … n        {"t":"<table>","r":<row as PostgreSQL wrote it>}
//   last         {"end":{"tables":{"<table>":{"rows":…,"sha256":…}},"sha256":"<all lines above>"}}
// It holds personal data of minors and password hashes: created with mode 0600, never logged, and
// encrypted (cipher.ts) when a key is given.
import { createHash } from 'node:crypto';
import { open, rename, rm } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import { encryptStream, openAcademyStreams } from './cipher.js';
import { AcademyTransferError, type TableDigest } from './tables.js';

export const FILE_KIND = 'acadexy.academy';
export const FILE_VERSION = 1;

export interface FileHeader {
  kind: typeof FILE_KIND;
  version: typeof FILE_VERSION;
  exportedAt: string;
  /** schemaFingerprint() of the source. */
  schema: string;
  /** True = copy without credentials: it can be read, never imported. */
  redacted: boolean;
  academyId: string;
  slug: string;
  /** Row of `academies` as jsonb text. */
  academy: string;
}

export interface FileTrailer {
  tables: Record<string, TableDigest>;
  sha256: string;
}

export interface AcademyFileInfo {
  header: FileHeader;
  trailer: FileTrailer;
}

const ROW = /^\{"t":"([a-z][a-z0-9_]{0,62})","r":(\{.*\})\}$/s;

export function rowLine(table: string, row: string): string {
  return `{"t":"${table}","r":${row}}`;
}

/** Writes the lines and adds the trailer. The file appears complete or not at all. */
export async function writeAcademyFile(
  path: string,
  lines: AsyncIterable<string>,
  tables: () => Record<string, TableDigest>,
  key: Buffer | null = null,
): Promise<FileTrailer> {
  const partial = `${path}.partial`;
  const handle = await open(partial, 'wx', 0o600);
  let trailer: FileTrailer | undefined;
  async function* content() {
    const hash = createHash('sha256');
    for await (const line of lines) {
      const text = `${line}\n`;
      hash.update(text);
      yield text;
    }
    trailer = { tables: tables(), sha256: hash.digest('hex') };
    yield `${JSON.stringify({ end: trailer })}\n`;
  }
  try {
    const steps = key ? [createGzip(), encryptStream(key)] : [createGzip()];
    await pipeline([Readable.from(content()), ...steps, handle.createWriteStream()]);
    await rename(partial, path);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
  if (!trailer) throw new Error('unreachable: file without trailer');
  return trailer;
}

const damaged = (why: string) =>
  new AcademyTransferError('FILE_DAMAGED', `the file is not a complete academy file (${why})`);

function parse(line: string, what: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(line);
    if (typeof value === 'object' && value !== null) return value as Record<string, unknown>;
  } catch {
    // falls through: never echo the line (personal data)
  }
  throw damaged(what);
}

function headerOf(line: string): FileHeader {
  const header = parse(line, 'header') as unknown as FileHeader;
  if (header.kind !== FILE_KIND) throw damaged('not an academy file');
  if (header.version !== FILE_VERSION) {
    throw new AcademyTransferError('FILE_VERSION', `file version ${header.version} is not known`);
  }
  return header;
}

async function* textLines(path: string, key: Buffer | null): AsyncGenerator<string> {
  const streams = await openAcademyStreams(path, key);
  const gunzip = createGunzip();
  // pipeline() forwards read and gzip errors to the reader of `gunzip`.
  let failure: unknown;
  const done = pipeline([...streams, gunzip]).catch((error: unknown) => {
    failure = error;
  });
  try {
    yield* createInterface({ input: gunzip, crlfDelay: Number.POSITIVE_INFINITY });
    await done;
    // The text is only good when the whole file (and the tag of an encrypted one) was.
    if (failure) throw failure;
  } finally {
    gunzip.destroy();
    streams[0].destroy();
    await done;
  }
}

/** Reads the whole file and checks its hash, its structure and the count of every table. */
export async function verifyAcademyFile(
  path: string,
  key: Buffer | null = null,
): Promise<AcademyFileInfo> {
  const hash = createHash('sha256');
  const perTable = new Map<string, { rows: number; hash: ReturnType<typeof createHash> }>();
  let header: FileHeader | undefined;
  let trailer: FileTrailer | undefined;
  try {
    for await (const line of textLines(path, key)) {
      if (trailer) throw damaged('text after the end');
      if (!header) {
        header = headerOf(line);
      } else if (line.startsWith('{"end":')) {
        trailer = parse(line, 'end').end as FileTrailer;
        continue;
      } else {
        const match = ROW.exec(line);
        if (!match) throw damaged('row');
        const [, table = '', row = ''] = match;
        const entry = perTable.get(table) ?? { rows: 0, hash: createHash('sha256') };
        entry.rows += 1;
        entry.hash.update(row).update('\n');
        perTable.set(table, entry);
      }
      hash.update(`${line}\n`);
    }
  } catch (error) {
    if (error instanceof AcademyTransferError) throw error;
    const code = (error as NodeJS.ErrnoException).code ?? '';
    throw code === 'ENOENT' ? error : damaged('unreadable');
  }
  if (!header || !trailer) throw damaged('no end');
  if (trailer.sha256 !== hash.digest('hex')) throw damaged('hash');
  for (const [table, digest] of Object.entries(trailer.tables)) {
    const read = perTable.get(table);
    perTable.delete(table);
    const sha256 = (read?.hash ?? createHash('sha256')).digest('hex');
    if ((read?.rows ?? 0) !== digest.rows || sha256 !== digest.sha256) throw damaged(table);
  }
  if (perTable.size > 0) throw damaged('table not in the end record');
  return { header, trailer };
}

/** Rows of a file already checked with {@link verifyAcademyFile}, in file order. */
export async function* fileRows(
  path: string,
  key: Buffer | null = null,
): AsyncGenerator<{ table: string; row: string }> {
  for await (const line of textLines(path, key)) {
    const match = ROW.exec(line);
    if (match) yield { table: match[1] ?? '', row: match[2] ?? '' };
  }
}
