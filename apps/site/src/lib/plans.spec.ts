import { PLAN_CATALOG, TRIAL_DAYS } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { PRICING, SITE_PLANS, soles } from './plans';

describe('site plans', () => {
  it('follow the shared catalog (names, limits, prices)', () => {
    expect(SITE_PLANS.map((p) => p.name)).toEqual(PLAN_CATALOG.map((p) => p.name));
    expect(SITE_PLANS.map((p) => p.students)).toEqual([
      'Hasta 80 alumnos',
      'Hasta 250 alumnos',
      'Alumnos sin límite',
    ]);
    expect(SITE_PLANS.map((p) => p.monthly)).toEqual(['79', '129', '199']);
    expect(SITE_PLANS.map((p) => p.annual)).toEqual(['790', '1 290', '1 990']);
    expect(SITE_PLANS.filter((p) => p.recommended)).toHaveLength(1);
  });

  it('shows the trial, the annual months and the IGV note from shared', () => {
    expect(PRICING.trialDays).toBe(TRIAL_DAYS);
    expect(PRICING.freeMonths).toBe(2);
    expect(PRICING.taxNote).toBe('+ IGV (18 %)');
  });

  it('formats soles with a thin group separator and keeps cents', () => {
    expect(soles('2348.20')).toBe('2 348.20');
    expect(soles('79.00')).toBe('79');
  });
});
