import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { PROVISIONING_HEADERS, provisioningMessage } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request, { type Response } from 'supertest';

const pair = generateKeyPairSync('ed25519');
/** Raw public key, as `PROVISIONING_PUBLIC_KEY`. */
export const PANEL_PUBLIC_KEY = pair.publicKey
  .export({ format: 'der', type: 'spki' })
  .subarray(-32)
  .toString('base64url');

export interface SignOptions {
  audience?: string;
  timestamp?: number;
  nonce?: string;
  /** What the signature says, when it is not what is sent. */
  signedPath?: string;
  signedMethod?: string;
  signedBody?: Buffer;
  type?: string;
}

/** The Panel: signs like its API does. */
export class PanelClient {
  constructor(
    private readonly app: NestExpressApplication,
    private readonly audience: string,
  ) {}

  send(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    body?: object | Buffer,
    o: SignOptions = {},
  ): Promise<Response> {
    const url = `/api/v1/provisioning/academies${path}`;
    const bytes = Buffer.isBuffer(body) ? body : body ? Buffer.from(JSON.stringify(body)) : null;
    const timestamp = String(o.timestamp ?? Math.floor(Date.now() / 1000));
    const nonce = o.nonce ?? randomBytes(16).toString('base64url');
    const message = provisioningMessage({
      audience: o.audience ?? this.audience,
      method: o.signedMethod ?? method,
      path: o.signedPath ?? url,
      timestamp,
      nonce,
      bodySha256: createHash('sha256')
        .update(o.signedBody ?? bytes ?? '')
        .digest('hex'),
    });
    const verb = method.toLowerCase() as 'get' | 'post' | 'put' | 'delete';
    let req = request(this.app.getHttpServer())
      [verb](url)
      .set(PROVISIONING_HEADERS.timestamp, timestamp)
      .set(PROVISIONING_HEADERS.nonce, nonce)
      .set(
        PROVISIONING_HEADERS.signature,
        sign(null, Buffer.from(message), pair.privateKey).toString('base64url'),
      );
    if (path.includes('/export')) req = req.buffer(true).parse(binary);
    if (!bytes) return req;
    req = req.set('Content-Type', o.type ?? 'application/json');
    // A string goes out as it is; superagent would serialize an object again.
    return req.send(Buffer.isBuffer(body) ? bytes : bytes.toString());
  }
}

function binary(res: Response, done: (e: Error | null, body: Buffer) => void): void {
  const chunks: Buffer[] = [];
  // superagent hands the raw stream to a parser; its type only knows the finished answer.
  const stream = res as unknown as NodeJS.ReadableStream;
  stream.on('data', (c: Buffer) => chunks.push(c));
  stream.on('end', () => done(null, Buffer.concat(chunks)));
}
