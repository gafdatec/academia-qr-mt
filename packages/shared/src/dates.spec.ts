import { describe, expect, it } from 'vitest';
import { addDaysIso, IsoDateSchema, limaToday } from './dates.js';

describe('dates', () => {
  it('limaToday uses America/Lima (UTC-5), not UTC', () => {
    expect(limaToday(new Date('2026-11-08T03:00:00Z'))).toBe('2026-11-07');
    expect(limaToday(new Date('2026-11-08T05:00:00Z'))).toBe('2026-11-08');
  });

  it('addDaysIso crosses months and years', () => {
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysIso('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('IsoDateSchema rejects impossible dates and datetimes', () => {
    expect(IsoDateSchema.safeParse('2026-02-28').success).toBe(true);
    for (const bad of ['2026-02-30', '2026-13-01', '2026-1-1', '2026-01-01T00:00:00Z', '']) {
      expect(IsoDateSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
});
