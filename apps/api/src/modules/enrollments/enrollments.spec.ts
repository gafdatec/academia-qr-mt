import { Prisma } from '@alq/database';
import { describe, expect, it } from 'vitest';
import { toFeePlanRef } from '../fee-plans/fee-plans.mapper.js';
import { isOutOfCategory } from './enrollments.mapper.js';

describe('isOutOfCategory', () => {
  const born = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

  it('compares the birth year with the inclusive range', () => {
    const range = { minBirthYear: 2016, maxBirthYear: 2017 };
    expect(isOutOfCategory(born('2016-01-01'), range)).toBe(false);
    expect(isOutOfCategory(born('2017-12-31'), range)).toBe(false);
    expect(isOutOfCategory(born('2015-12-31'), range)).toBe(true);
    expect(isOutOfCategory(born('2018-01-01'), range)).toBe(true);
  });

  it('open ends never exclude', () => {
    expect(isOutOfCategory(born('1990-05-05'), { minBirthYear: null, maxBirthYear: 2017 })).toBe(
      false,
    );
    expect(isOutOfCategory(born('2020-05-05'), { minBirthYear: null, maxBirthYear: null })).toBe(
      false,
    );
  });
});

describe('fee plan money', () => {
  it('leaves the API as a 2-decimal string', () => {
    const ref = toFeePlanRef({
      id: 'p1',
      name: 'Plan',
      amount: new Prisma.Decimal('120.5'),
      currency: 'PEN',
      billingMode: 'ENROLLMENT_CYCLE',
    });
    expect(ref.amount).toBe('120.50');
  });
});
