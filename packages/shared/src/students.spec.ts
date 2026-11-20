import { describe, expect, it } from 'vitest';
import {
  StudentCreateSchema,
  StudentGuardianUpdateSchema,
  StudentListQuerySchema,
  StudentUpdateSchema,
} from './students.js';
import { validGuardian } from './test-fixtures.js';

const base = {
  firstName: '  Mateo ',
  lastName: 'Quispe  Rojas',
  documentNumber: '70000099',
  birthDate: '2016-04-10',
  guardians: [{ mode: 'new', relationship: 'MOTHER', guardian: validGuardian }],
};
const create = (extra: Record<string, unknown> = {}) =>
  StudentCreateSchema.safeParse({ ...base, ...extra });

describe('StudentCreateSchema', () => {
  it('accepts a student with a new guardian and normalizes text', () => {
    const r = create();
    expect(r.success, JSON.stringify(r.error?.issues)).toBe(true);
    expect(r.data).toMatchObject({
      firstName: 'Mateo',
      lastName: 'Quispe Rojas',
      documentType: 'DNI',
    });
    expect(r.data?.guardians[0]).toMatchObject({ isPrimary: false, receivesNotifications: true });
  });

  it('accepts an existing guardian referenced by document (never by id)', () => {
    const existing = { mode: 'existing', documentNumber: '40000002', relationship: 'FATHER' };
    expect(create({ guardians: [existing] }).success).toBe(true);
    expect(create({ guardians: [{ ...existing, guardianId: crypto.randomUUID() }] }).success).toBe(
      false,
    );
  });

  it('needs 1..4 guardians, one primary at most, no repeated document', () => {
    const g = (n: string, isPrimary = false) => ({
      mode: 'existing',
      documentNumber: n,
      relationship: 'OTHER',
      isPrimary,
    });
    expect(create({ guardians: [] }).success).toBe(false);
    expect(
      create({ guardians: ['1', '2', '3', '4', '5'].map((d) => g(`4000000${d}`)) }).success,
    ).toBe(false);
    expect(create({ guardians: [g('40000001', true), g('40000002', true)] }).success).toBe(false);
    expect(create({ guardians: [g('40000001'), g('40000001')] }).success).toBe(false);
  });

  it('birth date must be a real date before the enrollment date', () => {
    expect(create({ birthDate: '2016-02-30' }).success).toBe(false);
    expect(create({ birthDate: '1900-01-01' }).success).toBe(false);
    expect(create({ enrollmentDate: '2016-04-10' }).success).toBe(false);
    expect(create({ enrollmentDate: '2026-03-01' }).success).toBe(true);
  });

  it('rejects mass assignment (status, qrVersion, photoPath, userId)', () => {
    for (const key of ['status', 'qrVersion', 'photoPath', 'userId', 'deletedAt']) {
      expect(create({ [key]: 'x' }).success, key).toBe(false);
    }
  });
});

describe('StudentUpdateSchema / StudentGuardianUpdateSchema', () => {
  it('partial, strict and non-empty', () => {
    expect(StudentUpdateSchema.safeParse({ status: 'SUSPENDED' }).success).toBe(true);
    expect(StudentUpdateSchema.safeParse({}).success).toBe(false);
    expect(StudentUpdateSchema.safeParse({ qrVersion: 2 }).success).toBe(false);
    expect(
      StudentUpdateSchema.safeParse({ birthDate: '2020-01-01', enrollmentDate: '2019-01-01' })
        .success,
    ).toBe(false);
  });

  it('a guardian can be promoted to primary but not demoted', () => {
    expect(StudentGuardianUpdateSchema.safeParse({ isPrimary: true }).success).toBe(true);
    expect(StudentGuardianUpdateSchema.safeParse({ isPrimary: false }).success).toBe(false);
  });

  it('F15: the list accepts uniform=pending and nothing else', () => {
    expect(StudentListQuerySchema.parse({ uniform: 'pending' }).uniform).toBe('pending');
    expect(StudentListQuerySchema.parse({}).uniform).toBeUndefined();
    expect(StudentListQuerySchema.safeParse({ uniform: 'delivered' }).success).toBe(false);
  });
});
