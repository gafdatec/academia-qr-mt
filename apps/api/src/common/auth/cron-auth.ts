import { createHash, timingSafeEqual } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../errors/app.exception.js';

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Scheduled jobs (`POST /cron/*`) are `@Public` for the session guards and authenticated with
 * `Authorization: Bearer <CRON_SECRET>`, compared in constant time. No secret configured → 503.
 */
export function assertCronSecret(secret: string | undefined, header: string | undefined): void {
  if (!secret) {
    throw new AppException(HttpStatus.SERVICE_UNAVAILABLE, 'SERVICE_UNAVAILABLE', {
      detail: 'Scheduled jobs are not configured.',
    });
  }
  const given = header?.startsWith('Bearer ') ? header.slice(7) : '';
  if (!timingSafeEqual(digest(given), digest(secret))) {
    throw new AppException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', {
      detail: 'Invalid scheduler credentials.',
    });
  }
}
