import { describe, expect, it } from 'vitest';
import { group, slot } from '@/test/catalog-fixtures';
import {
  birthYearsLabel,
  discountLabel,
  isGroupFull,
  isInCategory,
  netCents,
  occupancyLabel,
  paymentDayLabel,
  scheduleSummary,
} from './labels';

const money = (v: string) => `S/ ${v}`;

describe('catalog labels', () => {
  it('summarises a weekly schedule grouping days with the same hours', () => {
    expect(
      scheduleSummary([
        slot({ weekday: 'SATURDAY', startTime: '09:00', endTime: '10:30' }),
        slot({ weekday: 'WEDNESDAY' }),
        slot(),
      ]),
    ).toBe('Lun y Mié 16:00–17:30 · Sáb 09:00–10:30');
    expect(scheduleSummary([])).toBe('Sin horario');
  });

  it('applies the category rule of the API (birth year inside the range)', () => {
    const g = group({ minBirthYear: 2014, maxBirthYear: 2015 });
    expect(isInCategory('2015-12-31', g)).toBe(true);
    expect(isInCategory('2016-01-01', g)).toBe(false);
    expect(isInCategory('2001-01-01', group({ minBirthYear: null, maxBirthYear: null }))).toBe(
      true,
    );
    expect(birthYearsLabel(g)).toBe('2014–2015');
    expect(birthYearsLabel(group({ maxBirthYear: null }))).toBe('Desde 2014');
  });

  it('shows capacity and when the group is full (paused enrollments count)', () => {
    expect(occupancyLabel(group({ openEnrollments: 20 }))).toBe('20 / 20 alumnos');
    expect(isGroupFull(group({ openEnrollments: 20 }))).toBe(true);
    expect(isGroupFull(group({ capacity: null, openEnrollments: 300 }))).toBe(false);
  });

  it('computes the discounted fee in cents (half-up percent, like B10)', () => {
    expect(netCents('120.00', { discountPercent: 15, discountAmount: '0.00' })).toBe(10200);
    expect(netCents('99.99', { discountPercent: 50, discountAmount: '0.00' })).toBe(4999);
    expect(netCents('120.00', { discountPercent: 0, discountAmount: '30.50' })).toBe(8950);
    expect(discountLabel({ discountPercent: 0, discountAmount: '0.00' }, money)).toBeNull();
    expect(discountLabel({ discountPercent: 0, discountAmount: '30.50' }, money)).toBe('S/ 30.50');
  });

  it('names the payment day, warning about short months', () => {
    expect(paymentDayLabel('2026-03-15')).toBe('15 de cada mes');
    expect(paymentDayLabel('2026-01-31')).toBe('31 de cada mes (o el último día del mes)');
  });
});
