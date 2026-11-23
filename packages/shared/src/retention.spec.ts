import { describe, expect, it } from 'vitest';
import { can } from './permissions.js';
import {
  addYearsIso,
  anonymizationDate,
  PurgeRunQuerySchema,
  RetentionUpcomingQuerySchema,
  retentionDates,
} from './retention.js';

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

describe('F24 · upcoming anonymizations', () => {
  it('anonymizes on the later of 2 years after leaving and 30 days after the notice', () => {
    // Announced 30 days ahead (normal case): exactly the 2 years.
    expect(anonymizationDate('2024-12-20', '2026-11-20', '2026-11-23')).toBe('2026-12-20');
    // Backlog announced after the deploy: 30 days after the notice.
    expect(anonymizationDate('2023-05-01', '2026-11-23', '2026-11-23')).toBe('2026-12-23');
    // Not announced yet: the next run tells the admin, counted from today.
    expect(anonymizationDate('2023-05-01', null, '2026-11-23')).toBe('2026-12-23');
    expect(anonymizationDate('2024-12-30', null, '2026-11-23')).toBe('2026-12-30');
    // 29 Feb follows addYearsIso.
    expect(anonymizationDate('2024-02-29', '2026-01-01', '2026-01-01')).toBe('2026-02-28');
  });

  it('pages like every list and is for the admins of every site', () => {
    expect(RetentionUpcomingQuerySchema.parse({})).toEqual({ page: 1, pageSize: 25 });
    expect(RetentionUpcomingQuerySchema.safeParse({ pageSize: '101' }).success).toBe(false);
    expect(can('SYSTEM_ADMIN', 'retention', 'read')).toBe(true);
    expect(can('GENERAL_ADMIN', 'retention', 'read')).toBe(true);
    expect(can('GENERAL_ADMIN', 'retention', 'write')).toBe(false);
    for (const role of ['SITE_ADMIN', 'GUARDIAN', 'STUDENT'] as const) {
      expect(can(role, 'retention', 'read'), role).toBe(false);
    }
  });
});
