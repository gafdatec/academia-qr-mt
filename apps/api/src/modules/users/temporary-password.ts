import { randomInt } from 'node:crypto';
import { PasswordSchema } from '@alq/shared';

/** No look-alike characters (0/O, 1/l/I) so it can be read aloud or copied by hand. */
export const TEMPORARY_PASSWORD_ALPHABET =
  'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
export const TEMPORARY_PASSWORD_LENGTH = 16;

/**
 * One-time password for new or reset accounts (~92 bits, CSPRNG). Shown once to the
 * SYSTEM_ADMIN; the user must change it at first login (mustChangePassword).
 */
export function generateTemporaryPassword(): string {
  for (;;) {
    let value = '';
    for (let i = 0; i < TEMPORARY_PASSWORD_LENGTH; i++) {
      value += TEMPORARY_PASSWORD_ALPHABET[randomInt(TEMPORARY_PASSWORD_ALPHABET.length)];
    }
    if (PasswordSchema.safeParse(value).success) return value;
  }
}
