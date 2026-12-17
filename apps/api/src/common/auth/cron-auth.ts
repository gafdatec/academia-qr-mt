import { createHash, timingSafeEqual } from 'node:crypto';
import { HttpStatus, Logger } from '@nestjs/common';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { AppException } from '../errors/app.exception.js';

const digest = (value: string) => createHash('sha256').update(value).digest();
const logger = new Logger('CronAuth');

/**
 * F41 · `Authorization: Bearer <secret>` of a server-to-server route, compared in constant time.
 * No secret configured → 503 (the route is off).
 */
export function assertBearer(
  secret: string | undefined,
  header: string | undefined,
  what: string,
): void {
  if (!secret) {
    throw new AppException(HttpStatus.SERVICE_UNAVAILABLE, 'SERVICE_UNAVAILABLE', {
      detail: `${what} are not configured.`,
    });
  }
  const given = digest(header?.startsWith('Bearer ') ? header.slice(7) : '');
  if (timingSafeEqual(given, digest(secret))) return;
  throw new AppException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', {
    detail: 'Invalid credentials.',
  });
}

export type CronSecrets = Pick<AppConfig, 'CRON_SECRET' | 'CRON_SECRET_PREVIOUS'>;

/**
 * Scheduled jobs (`POST /cron/*`) are `@Public` for the session guards and authenticated with
 * `Authorization: Bearer <CRON_SECRET>`, compared in constant time. No secret configured → 503.
 *
 * B20 · rotation: while `CRON_SECRET_PREVIOUS` is set the old value is accepted too (both
 * digests are always compared, so the timing does not tell which one matched) and every use
 * logs a warning with the job name only, so the operator knows when it can be removed.
 */
export function assertCronSecret(
  secrets: CronSecrets,
  header: string | undefined,
  job = 'cron',
): void {
  const { CRON_SECRET: current, CRON_SECRET_PREVIOUS: previous } = secrets;
  if (!current) {
    throw new AppException(HttpStatus.SERVICE_UNAVAILABLE, 'SERVICE_UNAVAILABLE', {
      detail: 'Scheduled jobs are not configured.',
    });
  }
  const given = digest(header?.startsWith('Bearer ') ? header.slice(7) : '');
  const matchesCurrent = timingSafeEqual(given, digest(current));
  const matchesPrevious = previous ? timingSafeEqual(given, digest(previous)) : false;
  if (matchesCurrent) return;
  if (matchesPrevious) {
    logger.warn(`${job}: authenticated with CRON_SECRET_PREVIOUS (rotation in progress)`);
    return;
  }
  throw new AppException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', {
    detail: 'Invalid scheduler credentials.',
  });
}
