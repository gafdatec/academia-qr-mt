import { describe, expect, it } from 'vitest';
import {
  GuardianCreateSchema,
  GuardianLookupQuerySchema,
  GuardianSelfUpdateSchema,
  GuardianUpdateSchema,
} from './guardians.js';
import { validGuardian } from './test-fixtures.js';

describe('GuardianCreateSchema', () => {
  it('accepts a minimal guardian and applies defaults', () => {
    const r = GuardianCreateSchema.safeParse(validGuardian);
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({
      documentType: 'DNI',
      email: 'rosa.quispe@example.com',
      notifyByEmail: true,
      imageConsent: false,
    });
  });

  it('requires the data consent (Ley 29733)', () => {
    expect(GuardianCreateSchema.safeParse({ ...validGuardian, dataConsent: false }).success).toBe(
      false,
    );
    const { dataConsent: _, ...without } = validGuardian;
    expect(GuardianCreateSchema.safeParse(without).success).toBe(false);
  });

  it('checks the document against its type and rejects unknown keys', () => {
    expect(
      GuardianCreateSchema.safeParse({ ...validGuardian, documentNumber: 'AB1234' }).success,
    ).toBe(false);
    expect(
      GuardianCreateSchema.safeParse({
        ...validGuardian,
        documentType: 'PASSPORT',
        documentNumber: 'AB1234',
      }).success,
    ).toBe(true);
    expect(GuardianCreateSchema.safeParse({ ...validGuardian, userId: 'x' }).success).toBe(false);
  });
});

describe('GuardianUpdateSchema / GuardianSelfUpdateSchema', () => {
  it('data consent can only be recorded, never withdrawn', () => {
    expect(GuardianUpdateSchema.safeParse({ dataConsent: true }).success).toBe(true);
    expect(GuardianUpdateSchema.safeParse({ dataConsent: false }).success).toBe(false);
    expect(GuardianUpdateSchema.safeParse({ imageConsent: false }).success).toBe(true);
    expect(GuardianUpdateSchema.safeParse({}).success).toBe(false);
  });

  it('a guardian cannot change identity or email on their own profile', () => {
    expect(GuardianSelfUpdateSchema.safeParse({ phone: '987654321' }).success).toBe(true);
    for (const key of ['email', 'documentNumber', 'firstName', 'dataConsent']) {
      expect(GuardianSelfUpdateSchema.safeParse({ [key]: 'x' }).success, key).toBe(false);
    }
  });

  it('lookup defaults to DNI and validates the pair', () => {
    expect(GuardianLookupQuerySchema.parse({ documentNumber: '40000001' }).documentType).toBe(
      'DNI',
    );
    expect(GuardianLookupQuerySchema.safeParse({ documentNumber: '4000' }).success).toBe(false);
  });
});
