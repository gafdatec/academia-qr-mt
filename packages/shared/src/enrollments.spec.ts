import { describe, expect, it } from 'vitest';
import {
  EnrollmentCreateSchema,
  EnrollmentEndSchema,
  EnrollmentListQuerySchema,
  EnrollmentUpdateSchema,
} from './enrollments.js';

const ID = '0198a0a0-0000-7000-8000-000000000001';
const ID2 = '0198a0a0-0000-7000-8000-000000000002';

describe('EnrollmentCreateSchema', () => {
  it('defaults: no discount, category enforced', () => {
    expect(EnrollmentCreateSchema.parse({ studentId: ID, groupId: ID2 })).toEqual({
      studentId: ID,
      groupId: ID2,
      discountAmount: '0.00',
      discountPercent: 0,
      allowOutOfCategory: false,
    });
  });

  it('B10: percent discount (0-100, integer), never together with an amount', () => {
    const base = { studentId: ID, groupId: ID2, feePlanId: ID, discountReason: 'Media beca' };
    expect(EnrollmentCreateSchema.parse({ ...base, discountPercent: 50 }).discountPercent).toBe(50);
    for (const bad of [101, -1, 12.5]) {
      expect(EnrollmentCreateSchema.safeParse({ ...base, discountPercent: bad }).success).toBe(
        false,
      );
    }
    const both = EnrollmentCreateSchema.safeParse({
      ...base,
      discountPercent: 20,
      discountAmount: '10',
    });
    expect(both.success).toBe(false);
    // A percent needs a reason and a plan too.
    expect(
      EnrollmentCreateSchema.safeParse({ studentId: ID, groupId: ID2, discountPercent: 20 })
        .success,
    ).toBe(false);
    expect(
      EnrollmentUpdateSchema.safeParse({ discountPercent: 20, discountAmount: '5' }).success,
    ).toBe(false);
  });

  it('B10: optional billing anchor date', () => {
    expect(
      EnrollmentCreateSchema.parse({ studentId: ID, groupId: ID2, billingAnchorDate: '2026-12-15' })
        .billingAnchorDate,
    ).toBe('2026-12-15');
    expect(
      EnrollmentCreateSchema.safeParse({ studentId: ID, groupId: ID2, billingAnchorDate: '15/12' })
        .success,
    ).toBe(false);
  });

  it('a discount needs a reason and a fee plan', () => {
    const base = { studentId: ID, groupId: ID2, discountAmount: '20' };
    expect(EnrollmentCreateSchema.safeParse({ ...base, feePlanId: ID }).success).toBe(false);
    expect(EnrollmentCreateSchema.safeParse({ ...base, discountReason: 'Beca' }).success).toBe(
      false,
    );
    const ok = EnrollmentCreateSchema.parse({ ...base, feePlanId: ID, discountReason: 'Beca' });
    expect(ok.discountAmount).toBe('20.00');
  });

  it('rejects bad dates, unknown keys and status', () => {
    expect(
      EnrollmentCreateSchema.safeParse({ studentId: ID, groupId: ID2, startDate: '2026-02-30' })
        .success,
    ).toBe(false);
    expect(
      EnrollmentCreateSchema.safeParse({ studentId: ID, groupId: ID2, status: 'ENDED' }).success,
    ).toBe(false);
  });
});

describe('update / end / list', () => {
  it('update cannot end an enrollment', () => {
    expect(EnrollmentUpdateSchema.safeParse({ status: 'ENDED' }).success).toBe(false);
    expect(EnrollmentUpdateSchema.safeParse({ status: 'PAUSED' }).success).toBe(true);
    expect(EnrollmentUpdateSchema.safeParse({}).success).toBe(false);
  });

  it('end accepts an optional date and reason', () => {
    expect(EnrollmentEndSchema.parse({})).toEqual({});
    expect(EnrollmentEndSchema.safeParse({ endDate: 'today' }).success).toBe(false);
  });

  it('list defaults to OPEN enrollments', () => {
    expect(EnrollmentListQuerySchema.parse({}).status).toBe('OPEN');
    expect(EnrollmentListQuerySchema.safeParse({ status: 'X' }).success).toBe(false);
  });
});
