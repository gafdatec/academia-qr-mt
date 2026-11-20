import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';

/**
 * Private object storage (one bucket per use). Keys are relative object paths such as
 * `students/<studentId>/<uuid>.webp`; they are never URLs and never come from clients.
 */
export interface ObjectStorage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** Best effort is up to the caller; missing keys are not an error. */
  remove(keys: readonly string[]): Promise<void>;
  /** Short-lived URL to read one private object. */
  signedUrl(key: string, ttlSeconds: number): Promise<string>;
}

export const PHOTO_STORAGE = Symbol('PHOTO_STORAGE');

/** Object keys accepted by every driver (no `..`, no leading slash, known image extension). */
export const OBJECT_KEY = /^[a-z0-9]+(?:\/[a-z0-9-]+)+\.(?:jpg|png|webp)$/;

export function assertObjectKey(key: string): void {
  if (!OBJECT_KEY.test(key)) throw new Error('invalid object key');
}

export function storageUnavailable(cause?: unknown): AppException {
  return new AppException(HttpStatus.SERVICE_UNAVAILABLE, 'STORAGE_UNAVAILABLE', {
    detail: 'The file storage is not available. Try again later.',
    cause,
  });
}
