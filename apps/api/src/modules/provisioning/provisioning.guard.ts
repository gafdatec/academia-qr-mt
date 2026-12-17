import { createPublicKey, type KeyObject, verify } from 'node:crypto';
import {
  PROVISIONING_HEADERS,
  PROVISIONING_NONCE_RE,
  PROVISIONING_SIGNATURE_RE,
  PROVISIONING_WINDOW_SECONDS,
  provisioningMessage,
} from '@alq/shared';
import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { AppException } from '../../common/errors/app.exception.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { bodySha256 } from '../../infra/http/body-hash.js';
import { serviceOrigin } from '../../infra/prisma/academy-url.js';
import { scopedKey } from '../../infra/redis/academy-key.js';
import { RedisService } from '../../infra/redis/redis.service.js';

/** SubjectPublicKeyInfo header of an Ed25519 key. */
const SPKI = Buffer.from('302a300506032b6570032100', 'hex');

const unavailable = (detail: string) =>
  new AppException(HttpStatus.SERVICE_UNAVAILABLE, 'SERVICE_UNAVAILABLE', { detail });

/** One answer for every reason: the caller is the Panel, which knows what it signed. */
const refused = () =>
  new AppException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', { detail: 'Invalid signature.' });

/**
 * PB14 · only the Panel Acadexy passes: Ed25519 signature over the pool, method, path, time,
 * nonce and body (`provisioningMessage` of @alq/shared). Each signature works once: without Redis
 * to remember it nothing is accepted (503), because these routes delete academies.
 */
@Injectable()
export class ProvisioningGuard implements CanActivate {
  private readonly key: KeyObject | null;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly redis: RedisService,
  ) {
    const raw = config.PROVISIONING_PUBLIC_KEY;
    this.key = raw
      ? createPublicKey({
          key: Buffer.concat([SPKI, Buffer.from(raw, 'base64url')]),
          format: 'der',
          type: 'spki',
        })
      : null;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.key || this.config.TENANCY_MODE !== 'pool') {
      throw unavailable('Provisioning is not configured.');
    }
    const req = context.switchToHttp().getRequest<Request>();
    const header = (name: string) => req.get(name) ?? '';
    const timestamp = header(PROVISIONING_HEADERS.timestamp);
    const nonce = header(PROVISIONING_HEADERS.nonce);
    const signature = header(PROVISIONING_HEADERS.signature);
    const body = bodySha256(req);
    if (
      body === null ||
      !/^\d{10}$/.test(timestamp) ||
      !PROVISIONING_NONCE_RE.test(nonce) ||
      !PROVISIONING_SIGNATURE_RE.test(signature) ||
      Math.abs(Date.now() / 1000 - Number(timestamp)) > PROVISIONING_WINDOW_SECONDS
    ) {
      throw refused();
    }
    const message = provisioningMessage({
      audience: serviceOrigin(this.config),
      method: req.method,
      path: req.originalUrl,
      timestamp,
      nonce,
      bodySha256: body,
    });
    if (!verify(null, Buffer.from(message), this.key, Buffer.from(signature, 'base64url'))) {
      throw refused();
    }
    if (!(await this.firstUse(nonce))) throw refused();
    return true;
  }

  private async firstUse(nonce: string): Promise<boolean> {
    try {
      const key = scopedKey(`provisioning:nonce:${nonce}`);
      // Twice the window: a timestamp from the future lives longer than one.
      const ttl = PROVISIONING_WINDOW_SECONDS * 2 + 60;
      return (await this.redis.client.set(key, '1', 'EX', ttl, 'NX')) === 'OK';
    } catch {
      throw unavailable('The request cannot be checked now. Try again later.');
    }
  }
}
