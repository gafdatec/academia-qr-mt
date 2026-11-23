import { describe, expect, it } from 'vitest';
import { addYearsIso, PurgeRunQuerySchema, retentionDates } from './retention.js';

describe('B19 · retention dates', () => {
  it('adds whole years; 29 Feb falls back to 28 Feb in a common year', () => {
    expect(addYearsIso('2026-11-23', -2)).toBe('2024-11-23');
    expect(addYearsIso('2024-02-29', -2)).toBe('2022-02-28');
    expect(addYearsIso('2024-02-29', 4)).toBe('2028-02-29');
  });

  it('2 years after leaving, 30 days of notice, 5 tax years for the payer', () => {
    expect(retentionDates('2026-11-23')).toEqual({
      leftOnOrBefore: '2024-11-23',
      noticeLeftOnOrBefore: '2024-12-23',
      noticedOnOrBefore: '2026-10-24',
      paidOnOrBefore: '2021-11-23',
      anonymizeOn: '2026-12-23',
    });
  });

  it('dryRun query: 1/true on, default off, anything else rejected', () => {
    expect(PurgeRunQuerySchema.parse({})).toEqual({ dryRun: false });
    expect(PurgeRunQuerySchema.parse({ dryRun: '1' })).toEqual({ dryRun: true });
    expect(PurgeRunQuerySchema.parse({ dryRun: 'true' })).toEqual({ dryRun: true });
    expect(PurgeRunQuerySchema.parse({ dryRun: 'false' })).toEqual({ dryRun: false });
    expect(PurgeRunQuerySchema.safeParse({ dryRun: 'yes' }).success).toBe(false);
  });
});
