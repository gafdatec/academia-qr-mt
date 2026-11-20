import type { SiteDto } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { diffSite, toDecimal } from './sites.mapper.js';

function baseDto(overrides: Partial<SiteDto> = {}): SiteDto {
  return {
    id: '1',
    code: 'AA-01',
    name: 'Test',
    address: 'Av. Test 123',
    reference: null,
    district: 'Lima',
    province: 'Lima',
    department: 'Lima',
    latitude: null,
    longitude: null,
    mapsUrl: null,
    phone: null,
    email: null,
    status: 'ACTIVE' as const,
    checkInOpensMinutesBefore: 30,
    lateToleranceMinutes: 10,
    paymentGraceDays: 0,
    dueSoonReminderDays: 3,
    makeupCreditDays: 30,
    sendAttendanceEmails: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
}

describe('sites.mapper diffSite', () => {
  it('returns empty diff for identical objects', () => {
    const a = baseDto({ latitude: null });
    const b = baseDto({ latitude: null });
    const diff = diffSite(a, b);
    expect(diff.before).toEqual({});
    expect(diff.after).toEqual({});
  });

  it('returns only changed keys', () => {
    const before = baseDto({ name: 'Old', lateToleranceMinutes: 10 });
    const after = baseDto({ name: 'New', lateToleranceMinutes: 15 });
    const diff = diffSite(before, after);
    expect(diff.before).toEqual({ name: 'Old', lateToleranceMinutes: 10 });
    expect(diff.after).toEqual({ name: 'New', lateToleranceMinutes: 15 });
  });

  it('handles null vs number for latitude', () => {
    const before = baseDto({ latitude: null });
    const after = baseDto({ latitude: -12.05 });
    const diff = diffSite(before, after);
    expect(diff.before).toEqual({ latitude: null });
    expect(diff.after).toEqual({ latitude: -12.05 });
  });

  it('ignores bookkeeping timestamps', () => {
    const diff = diffSite(baseDto(), baseDto({ updatedAt: '2026-02-01T00:00:00.000Z' }));
    expect(diff.after).toEqual({});
  });
});

describe('sites.mapper toDecimal', () => {
  it('keeps undefined/null and stores 6 exact decimals', () => {
    expect(toDecimal(undefined)).toBeUndefined();
    expect(toDecimal(null)).toBeNull();
    expect(toDecimal(-12.065432)?.toString()).toBe('-12.065432');
    expect(toDecimal(0)?.toString()).toBe('0');
  });
});
