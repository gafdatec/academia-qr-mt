import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { API_PREFIX } from '@alq/shared';
import type { LocalSigner } from './local-signer.js';
import { academyPrefix, assertObjectKey, type ObjectStorage } from './object-storage.js';

/** Route of {@link LocalStorageController}; the token carries the key and expiry. */
export const LOCAL_FILES_ROUTE = 'storage/local';

/**
 * Development/test driver: files in `<root>/<bucket>/<key>`; reads go through a signed,
 * expiring API URL. Refused in production by the env schema.
 */
export class LocalObjectStorage implements ObjectStorage {
  private readonly root: string;

  constructor(
    rootDir: string,
    bucket: string,
    /** Origin of the current academy (B41: the subdomain in a pool). */
    private readonly appUrl: () => string,
    private readonly signer: LocalSigner,
  ) {
    this.root = resolve(rootDir, bucket);
  }

  async put(key: string, body: Buffer): Promise<void> {
    const path = this.pathOf(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body, { flag: 'wx' });
  }

  async remove(keys: readonly string[]): Promise<void> {
    await Promise.all(keys.map((key) => rm(this.pathOf(key), { force: true })));
  }

  async removeAcademy(): Promise<void> {
    await rm(resolve(this.root, academyPrefix()), { recursive: true, force: true });
  }

  async signedUrl(key: string, ttlSeconds: number): Promise<string> {
    assertObjectKey(key);
    const token = this.signer.sign(key, Date.now() + ttlSeconds * 1000);
    return `${this.appUrl().replace(/\/$/, '')}${API_PREFIX}/${LOCAL_FILES_ROUTE}/${token}`;
  }

  /** Bytes of a verified key, or null when the file does not exist. */
  async read(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.pathOf(key));
    } catch {
      return null;
    }
  }

  private pathOf(key: string): string {
    assertObjectKey(key);
    const path = resolve(this.root, key);
    if (!path.startsWith(this.root + sep)) throw new Error('invalid object key');
    return path;
  }
}
