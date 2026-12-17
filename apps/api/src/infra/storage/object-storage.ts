import { currentAcademyScope, requireAcademyId } from '@alq/database';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';

/**
 * Private object storage (one bucket per use). Keys are relative object paths such as
 * `academies/<academyId>/students/<studentId>/<uuid>.webp` (B41; `students/…` before); they are
 * never URLs and never come from clients.
 */
export interface ObjectStorage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** Best effort is up to the caller; missing keys are not an error. */
  remove(keys: readonly string[]): Promise<void>;
  /** PB14: every file of the academy of the current scope (it is being deleted). */
  removeAcademy(): Promise<void>;
  /** Short-lived URL to read one private object. */
  signedUrl(key: string, ttlSeconds: number): Promise<string>;
}

export const PHOTO_STORAGE = Symbol('PHOTO_STORAGE');

/** Object keys accepted by every driver (no `..`, no leading slash, known image extension). */
export const OBJECT_KEY = /^[a-z0-9]+(?:\/[a-z0-9-]+)+\.(?:jpg|png|webp)$/;

const ACADEMIES = 'academies/';

/** B41 · key of a new object of the current academy: `academies/<academyId>/<path>`. */
export function academyObjectKey(path: string): string {
  return `${ACADEMIES}${requireAcademyId()}/${path}`;
}

/** Prefix of every file of the current academy. Throws without one: it must never be ''. */
export const academyPrefix = (): string => `${ACADEMIES}${requireAcademyId()}/`;

/**
 * Every driver calls this before touching an object. B41: a key under `academies/` must be of
 * the academy of the current scope, whatever row it came from (the CHECK of `students.photo_path`
 * says the same in the database).
 */
export function assertObjectKey(key: string): void {
  const academyId = currentAcademyScope()?.academyId;
  const foreign = key.startsWith(ACADEMIES) && !key.startsWith(`${ACADEMIES}${academyId}/`);
  if (!OBJECT_KEY.test(key) || foreign) throw new Error('invalid object key');
}

export function storageUnavailable(cause?: unknown): AppException {
  return new AppException(HttpStatus.SERVICE_UNAVAILABLE, 'STORAGE_UNAVAILABLE', {
    detail: 'The file storage is not available. Try again later.',
    cause,
  });
}
