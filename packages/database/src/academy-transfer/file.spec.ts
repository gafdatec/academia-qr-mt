import { randomBytes } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseFileKey } from './cipher.js';
import { FILE_KIND, FILE_VERSION, fileRows, verifyAcademyFile, writeAcademyFile } from './file.js';
import type { TableDigest } from './tables.js';

/** B42 · the encrypted file of an academy (no database: the content is made by hand). */
const KEY = randomBytes(32);
const SECRET = 'Ñandú Quispe 71234567';
let dir: string;
let sealed: string;

const header = JSON.stringify({
  kind: FILE_KIND,
  version: FILE_VERSION,
  exportedAt: '2026-12-17T00:00:00.000Z',
  schema: 's',
  redacted: false,
  academyId: 'a',
  slug: 'los-andes',
  academy: JSON.stringify({ name: SECRET }),
});

async function write(name: string, key: Buffer | null): Promise<string> {
  const path = join(dir, name);
  async function* lines() {
    yield header;
  }
  await writeAcademyFile(path, lines(), () => ({}) as Record<string, TableDigest>, key);
  return path;
}

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (e: { code?: string }) => e.code ?? 'error',
  );

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'alq-b42-'));
  sealed = await write('sealed', KEY);
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe('encrypted academy file (B42)', () => {
  it('opens only with its key and keeps mode 0600', async () => {
    expect((await verifyAcademyFile(sealed, KEY)).header.slug).toBe('los-andes');
    expect(await code(verifyAcademyFile(sealed))).toBe('KEY');
    expect(await code(verifyAcademyFile(sealed, randomBytes(32)))).toBe('FILE_DAMAGED');
    expect((await stat(sealed)).mode & 0o777).toBe(0o600);
  });

  it('is not a gzip anybody can open, and two files never look the same', async () => {
    const bytes = await readFile(sealed);
    expect(bytes.subarray(0, 8).toString('latin1')).toBe('ACDXENC1');
    expect(() => gunzipSync(bytes.subarray(20, -16))).toThrow();
    expect(bytes.equals(await readFile(await write('again', KEY)))).toBe(false);
  });

  it('refuses a file changed in any part or cut', async () => {
    const bytes = await readFile(sealed);
    // version of the magic is covered by "unreadable"; here: IV, text and tag
    for (const at of [9, 25, bytes.length - 30, bytes.length - 1]) {
      const bad = Buffer.from(bytes);
      bad[at] = (bad[at] ?? 0) ^ 1;
      const path = join(dir, 'bad');
      await writeFile(path, bad);
      expect(await code(verifyAcademyFile(path, KEY)), `byte ${at}`).toBe('FILE_DAMAGED');
    }
    for (const length of [10, 30, bytes.length - 1]) {
      const path = join(dir, 'cut');
      await writeFile(path, bytes.subarray(0, length));
      expect(await code(verifyAcademyFile(path, KEY)), `cut at ${length}`).toBe('FILE_DAMAGED');
    }
  });

  it('the second reading (import) also fails when the tag is wrong', async () => {
    const bad = Buffer.from(await readFile(sealed));
    bad[bad.length - 1] = (bad[bad.length - 1] ?? 0) ^ 1;
    const path = join(dir, 'bad-tag');
    await writeFile(path, bad);
    const read = async () => {
      for await (const _ of fileRows(path, KEY)) {
        // nothing: the header is not a row
      }
    };
    await expect(read()).rejects.toThrow();
  });

  it('a plain file (copies of the Panel, older exports) still opens, with or without a key', async () => {
    const plain = await write('plain', null);
    expect(gunzipSync(await readFile(plain)).toString()).toContain(SECRET);
    expect((await verifyAcademyFile(plain)).header.slug).toBe('los-andes');
    expect((await verifyAcademyFile(plain, KEY)).header.slug).toBe('los-andes');
  });

  it('leaves no partial file, and only takes a key of 32 bytes', async () => {
    expect((await readdir(dir)).filter((f) => f.endsWith('.partial'))).toEqual([]);
    expect(parseFileKey(KEY.toString('base64url')).equals(KEY)).toBe(true);
    for (const bad of ['', 'abc', `${KEY.toString('base64url')}A`, KEY.toString('hex')]) {
      expect(() => parseFileKey(bad)).toThrow(/32 bytes/);
    }
  });
});
