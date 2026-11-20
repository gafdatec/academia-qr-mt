import { describe, expect, it } from 'vitest';
import {
  AccountStatusSchema,
  DocumentNumberSchema,
  isValidDocument,
  maskDocument,
} from './people.js';

describe('documents', () => {
  it.each([
    ['DNI', '12345678', true],
    ['DNI', '1234567', false],
    ['DNI', '1234567A', false],
    ['CE', '001234567', true],
    ['PASSPORT', 'AB12345', true],
    ['PASSPORT', 'AB1', false],
    ['OTHER', 'X123', true],
  ] as const)('%s %s -> %s', (type, number, ok) => {
    expect(isValidDocument(type, number)).toBe(ok);
  });

  it('normalizes the number: trimmed and uppercased; rejects symbols', () => {
    expect(DocumentNumberSchema.parse('  ab12345 ')).toBe('AB12345');
    expect(DocumentNumberSchema.safeParse('12.345.678').success).toBe(false);
    expect(DocumentNumberSchema.safeParse("1234'5678").success).toBe(false);
  });

  it('maskDocument keeps only the last 3 characters', () => {
    expect(maskDocument('12345678')).toBe('*****678');
    expect(maskDocument('AB')).toBe('**');
  });

  it('AccountStatusSchema only accepts ACTIVE / INACTIVE', () => {
    expect(AccountStatusSchema.safeParse({ status: 'INACTIVE' }).success).toBe(true);
    expect(AccountStatusSchema.safeParse({ status: 'LOCKED' }).success).toBe(false);
    expect(AccountStatusSchema.safeParse({ status: 'ACTIVE', role: 'X' }).success).toBe(false);
  });
});
