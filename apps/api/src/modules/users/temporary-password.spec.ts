import { PasswordSchema } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import {
  generateTemporaryPassword,
  TEMPORARY_PASSWORD_ALPHABET,
  TEMPORARY_PASSWORD_LENGTH,
} from './temporary-password.js';

describe('generateTemporaryPassword', () => {
  it('1000 samples: right length, alphabet and B4 password policy; no repeats', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const value = generateTemporaryPassword();
      expect(value).toHaveLength(TEMPORARY_PASSWORD_LENGTH);
      for (const char of value) expect(TEMPORARY_PASSWORD_ALPHABET).toContain(char);
      expect(PasswordSchema.safeParse(value).success).toBe(true);
      seen.add(value);
    }
    expect(seen.size).toBe(1000);
  });

  it('has no look-alike characters', () => {
    for (const char of '0O1lI') expect(TEMPORARY_PASSWORD_ALPHABET).not.toContain(char);
  });
});
