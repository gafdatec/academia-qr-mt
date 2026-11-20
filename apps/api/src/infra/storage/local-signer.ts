import { createHmac, timingSafeEqual } from 'node:crypto';
import { OBJECT_KEY } from './object-storage.js';

/**
 * HMAC-signed, expiring tokens for the `local` storage driver (development and tests only):
 * `<base64url(JSON {k, e})>.<base64url(HMAC-SHA256)>`. Mirrors the semantics of S3 presigned
 * URLs so the web and the e2e tests use the same flow.
 */
export class LocalSigner {
  private readonly key: Buffer;

  constructor(secret: string) {
    this.key = createHmac('sha256', 'alq:local-storage:v1').update(secret).digest();
  }

  sign(objectKey: string, expiresAtMs: number): string {
    const payload = Buffer.from(JSON.stringify({ k: objectKey, e: expiresAtMs })).toString(
      'base64url',
    );
    return `${payload}.${this.mac(payload)}`;
  }

  /** The object key, or null when the token is malformed, tampered with or expired. */
  verify(token: string, nowMs = Date.now()): string | null {
    const [payload, mac, extra] = token.split('.');
    if (!payload || !mac || extra !== undefined || payload.length > 400) return null;
    const expected = Buffer.from(this.mac(payload));
    const given = Buffer.from(mac);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as unknown;
      if (typeof data !== 'object' || data === null) return null;
      const { k, e } = data as { k?: unknown; e?: unknown };
      if (typeof k !== 'string' || typeof e !== 'number' || !OBJECT_KEY.test(k)) return null;
      return e > nowMs ? k : null;
    } catch {
      return null;
    }
  }

  private mac(payload: string): string {
    return createHmac('sha256', this.key).update(payload).digest('base64url');
  }
}
