import { Logger } from '@nestjs/common';
import {
  academyPrefix,
  assertObjectKey,
  type ObjectStorage,
  storageUnavailable,
} from './object-storage.js';
import {
  amzDate,
  authorizationHeader,
  EMPTY_SHA256,
  presignedQuery,
  type S3Credentials,
  sha256Hex,
  uriEncode,
} from './s3-signer.js';

const TIMEOUT_MS = 10_000;
/** Deletes at the same time when a whole academy goes. */
const REMOVE_BATCH = 10;
/** 100 000 files: more than any academy has, so a bucket that never empties does not loop. */
const REMOVE_ROUNDS = 100;

type Fetch = typeof fetch;

export interface S3StorageOptions extends S3Credentials {
  /** `https://storage.example.com` (no path). MinIO in tests may use http. */
  endpoint: string;
  bucket: string;
  /** `virtual` = `https://<bucket>.<endpoint host>/<key>` (Railway Buckets); `path` = `/<bucket>/<key>`. */
  urlStyle: 'virtual' | 'path';
}

/**
 * Private S3-compatible bucket (B14: Railway Buckets). Objects are written by the API with its
 * credentials and read by browsers through short-lived presigned GET URLs; the bucket is never
 * public and object keys never come from clients.
 */
export class S3ObjectStorage implements ObjectStorage {
  private readonly logger = new Logger(S3ObjectStorage.name);
  private readonly origin: string;
  private readonly host: string;
  private readonly pathPrefix: string;

  constructor(
    private readonly options: S3StorageOptions,
    private readonly fetchFn: Fetch = fetch,
    private readonly now: () => Date = () => new Date(),
  ) {
    const url = new URL(options.endpoint);
    if (options.urlStyle === 'virtual') {
      url.hostname = `${options.bucket}.${url.hostname}`;
      this.pathPrefix = '';
    } else {
      this.pathPrefix = `/${uriEncode(options.bucket)}`;
    }
    this.origin = url.origin;
    this.host = url.host;
  }

  /** Origin of the presigned URLs: the web CSP `img-src` must allow exactly this. */
  get publicOrigin(): string {
    return this.origin;
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    assertObjectKey(key);
    await this.call('PUT', key, body, {
      'content-type': contentType,
      'cache-control': 'private, max-age=3600',
    });
  }

  async remove(keys: readonly string[]): Promise<void> {
    for (const key of keys) assertObjectKey(key);
    // One DELETE per key (the multi-object DELETE needs Content-MD5); S3 answers 204 even for
    // a missing key, so removing twice is fine.
    for (const key of keys) await this.call('DELETE', key, undefined, {});
  }

  /** Lists and deletes until the prefix is empty (ListObjectsV2 gives up to 1000 keys a time). */
  async removeAcademy(): Promise<void> {
    const prefix = academyPrefix();
    for (let round = 0; round < REMOVE_ROUNDS; round++) {
      const xml = await this.call('GET', '', undefined, {}, { 'list-type': '2', prefix });
      const keys = [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1] ?? '');
      if (keys.length === 0) return;
      // Our keys need no XML escaping: anything else is not ours to guess.
      if (keys.some((k) => !k.startsWith(prefix) || !/^[\w./-]+$/.test(k) || k.includes('..'))) {
        this.logger.error('storage LIST answered a key that is not of the academy');
        throw storageUnavailable();
      }
      for (let i = 0; i < keys.length; i += REMOVE_BATCH) {
        const batch = keys.slice(i, i + REMOVE_BATCH);
        await Promise.all(batch.map((key) => this.call('DELETE', key, undefined, {})));
      }
    }
    throw storageUnavailable();
  }

  async signedUrl(key: string, ttlSeconds: number): Promise<string> {
    assertObjectKey(key);
    const path = this.pathOf(key);
    const query = presignedQuery(
      this.options,
      amzDate(this.now()),
      this.host,
      path,
      Math.max(1, Math.min(604_800, Math.floor(ttlSeconds))),
    );
    return `${this.origin}${path}?${query}`;
  }

  private pathOf(key: string): string {
    return `${this.pathPrefix}/${uriEncode(key, true)}`;
  }

  private async call(
    method: 'GET' | 'PUT' | 'DELETE',
    key: string,
    body: Buffer | undefined,
    extra: Record<string, string>,
    query: Record<string, string> = {},
  ): Promise<string> {
    const path = this.pathOf(key);
    const date = amzDate(this.now());
    const payloadHash = body ? sha256Hex(body) : EMPTY_SHA256;
    const headers: Record<string, string> = {
      ...extra,
      host: this.host,
      'x-amz-date': date,
      'x-amz-content-sha256': payloadHash,
    };
    const authorization = authorizationHeader(this.options, date, {
      method,
      path,
      query,
      headers,
      payloadHash,
    });
    const { host: _host, ...sent } = headers; // fetch sets Host itself (same value)
    let res: Response;
    try {
      const search = Object.keys(query)
        .sort()
        .map((k) => `${uriEncode(k)}=${uriEncode(query[k] ?? '')}`)
        .join('&');
      res = await this.fetchFn(`${this.origin}${path}${search ? `?${search}` : ''}`, {
        method,
        body: body ? new Uint8Array(body) : undefined,
        headers: { ...sent, authorization },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error(`storage ${method} failed: ${(error as Error).name}`);
      throw storageUnavailable(error);
    }
    // Drain the body so the connection is reused (S3 errors are small XML documents).
    const text = await res.text().catch(() => null);
    if (!res.ok) {
      // Status only: the body may echo the object key (student id).
      this.logger.error(`storage ${method} answered ${res.status}`);
      throw storageUnavailable();
    }
    // A list cut short must not look like an empty one.
    if (text === null && method === 'GET') throw storageUnavailable();
    return text ?? '';
  }
}
