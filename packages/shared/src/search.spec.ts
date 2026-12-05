import { describe, expect, it } from 'vitest';
import { DashboardQuerySchema } from './dashboard.js';
import {
  AttendanceReportQuerySchema,
  OverdueReportQuerySchema,
  PaymentsReportQuerySchema,
  REPORT_MAX_ROWS,
  reportRangeDays,
  StudentsReportQuerySchema,
} from './reports.js';
import { normalizeSearchText, SearchQuerySchema, searchTokens } from './search.js';

describe('search contract', () => {
  it('normalizes accents and case, keeps at most 6 words', () => {
    expect(normalizeSearchText('José ÑAHUI Cárdenas')).toBe('jose nahui cardenas');
    expect(searchTokens('  María-José  <script>  ')).toEqual(['maria', 'jose', 'script']);
    expect(searchTokens('a b c d e f g h')).toHaveLength(6);
  });

  it('q: 2-80 chars with at least one letter or digit; defaults', () => {
    expect(SearchQuerySchema.parse({ q: ' ma ' })).toEqual({
      q: 'ma',
      kind: 'all',
      status: 'active',
      limit: 20,
    });
    expect(SearchQuerySchema.safeParse({ q: 'm' }).success).toBe(false);
    expect(SearchQuerySchema.safeParse({ q: 'x'.repeat(81) }).success).toBe(false);
    expect(SearchQuerySchema.safeParse({ q: '%%%' }).success).toBe(false);
    expect(SearchQuerySchema.safeParse({}).success).toBe(false);
  });

  it('kind, status and limit are validated', () => {
    expect(SearchQuerySchema.safeParse({ q: 'ana', kind: 'users' }).success).toBe(false);
    expect(SearchQuerySchema.safeParse({ q: 'ana', status: 'deleted' }).success).toBe(false);
    expect(SearchQuerySchema.safeParse({ q: 'ana', limit: '21' }).success).toBe(false);
    expect(SearchQuerySchema.parse({ q: 'ana', limit: '5', kind: 'guardians' })).toMatchObject({
      limit: 5,
      kind: 'guardians',
    });
  });
});

describe('dashboard and reports contracts', () => {
  it('dashboard date is optional and must be a real date', () => {
    expect(DashboardQuerySchema.parse({})).toEqual({ period: '30d' });
    expect(DashboardQuerySchema.safeParse({ date: '2026-02-30' }).success).toBe(false);
  });

  it('format defaults to xlsx and accepts only csv/xlsx', () => {
    expect(OverdueReportQuerySchema.parse({})).toEqual({ format: 'xlsx' });
    expect(OverdueReportQuerySchema.safeParse({ format: 'pdf' }).success).toBe(false);
    expect(StudentsReportQuerySchema.parse({ format: 'csv' })).toEqual({
      format: 'csv',
      status: 'active',
    });
    expect(StudentsReportQuerySchema.safeParse({ groupId: 'x' }).success).toBe(false);
  });

  it('attendance range: from <= to, at most 92 days', () => {
    expect(reportRangeDays('2026-01-01', '2026-01-01')).toBe(1);
    expect(reportRangeDays('2026-01-01', '2026-04-02')).toBe(92);
    const ok = AttendanceReportQuerySchema.safeParse({ from: '2026-01-01', to: '2026-04-02' });
    expect(ok.success && ok.data.view).toBe('detail');
    expect(
      AttendanceReportQuerySchema.safeParse({ from: '2026-01-01', to: '2026-04-03' }).success,
    ).toBe(false);
    expect(
      AttendanceReportQuerySchema.safeParse({ from: '2026-02-01', to: '2026-01-31' }).success,
    ).toBe(false);
    expect(AttendanceReportQuerySchema.safeParse({ from: '2026-01-01' }).success).toBe(false);
  });

  it('payments range: at most 366 days, method and voided flag', () => {
    const q = PaymentsReportQuerySchema.parse({
      from: '2026-01-01',
      to: '2027-01-01',
      method: 'YAPE',
      includeVoided: 'true',
    });
    expect(q).toMatchObject({ method: 'YAPE', includeVoided: true, format: 'xlsx' });
    expect(
      PaymentsReportQuerySchema.safeParse({ from: '2026-01-01', to: '2027-01-02' }).success,
    ).toBe(false);
    expect(
      PaymentsReportQuerySchema.safeParse({ from: '2026-01-01', to: '2026-01-02', method: 'GOLD' })
        .success,
    ).toBe(false);
    expect(REPORT_MAX_ROWS).toBe(20_000);
  });
});
