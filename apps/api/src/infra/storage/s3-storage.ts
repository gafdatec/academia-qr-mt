import { Logger } from '@nestjs/common';
import { assertObjectKey, type ObjectStorage, storageUnavailable } from './object-storage.js';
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
    method: 'PUT' | 'DELETE',
    key: string,
    body: Buffer | undefined,
    extra: Record<string, string>,
  ): Promise<void> {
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
      query: {},
      headers,
      payloadHash,
    });
    const { host: _host, ...sent } = headers; // fetch sets Host itself (same value)
    let res: Response;
    try {
      res = await this.fetchFn(`${this.origin}${path}`, {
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
    await res.arrayBuffer().catch(() => undefined);
    if (!res.ok) {
      // Status only: the body may echo the object key (student id).
      this.logger.error(`storage ${method} answered ${res.status}`);
      throw storageUnavailable();
    }
  }
}
