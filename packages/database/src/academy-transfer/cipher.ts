// B42 · encrypted academy file: MAGIC (8) · IV (12) · AES-256-GCM of the gzip · tag (16).
// The key lives only in the operator's environment (ACADEMY_FILE_KEY), never in the file or a log.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { type Readable, Transform } from 'node:stream';
import { AcademyTransferError } from './tables.js';

const MAGIC = Buffer.from('ACDXENC1', 'latin1');
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEAD_BYTES = MAGIC.length + IV_BYTES;

/** 32 bytes in base64url, as `academy.mjs keygen` prints them. */
export function parseFileKey(text: string): Buffer {
  const key = /^[A-Za-z0-9_-]{43}$/.test(text) ? Buffer.from(text, 'base64url') : null;
  if (key?.length !== 32) {
    throw new AcademyTransferError('KEY', 'the file key must be 32 bytes in base64url');
  }
  return key;
}

/** gzip in → encrypted file out. */
export function encryptStream(key: Buffer): Transform {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(MAGIC);
  let started = false;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      if (!started) this.push(Buffer.concat([MAGIC, iv]));
      started = true;
      done(null, cipher.update(chunk));
    },
    flush(done) {
      this.push(cipher.final());
      done(null, cipher.getAuthTag());
    },
  });
}

/** The gzip of a file, decrypted when it is an encrypted one. The tag is checked at the end. */
export async function openAcademyStreams(
  path: string,
  key: Buffer | null,
): Promise<[Readable, ...Transform[]]> {
  const handle = await open(path, 'r');
  let head = Buffer.alloc(HEAD_BYTES);
  const tag = Buffer.alloc(TAG_BYTES);
  let size: number;
  try {
    ({ size } = await handle.stat());
    const { bytesRead } = await handle.read(head, 0, HEAD_BYTES, 0);
    head = head.subarray(0, bytesRead);
    if (!head.subarray(0, MAGIC.length).equals(MAGIC)) return [createReadStream(path)];
    if (size <= HEAD_BYTES + TAG_BYTES) {
      throw new AcademyTransferError('FILE_DAMAGED', 'the encrypted file is cut');
    }
    await handle.read(tag, 0, TAG_BYTES, size - TAG_BYTES);
  } finally {
    await handle.close();
  }
  if (!key) throw new AcademyTransferError('KEY', 'the file is encrypted: ACADEMY_FILE_KEY needed');
  const decipher = createDecipheriv('aes-256-gcm', key, head.subarray(MAGIC.length), {
    authTagLength: TAG_BYTES,
  });
  decipher.setAAD(MAGIC);
  decipher.setAuthTag(tag);
  return [createReadStream(path, { start: HEAD_BYTES, end: size - TAG_BYTES - 1 }), decipher];
}
