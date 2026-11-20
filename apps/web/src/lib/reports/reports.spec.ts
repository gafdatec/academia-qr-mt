import { describe, expect, it } from 'vitest';
import { downloadFilename } from '@/lib/api/client';
import { defaultRange, lastDays, monthStart, rangeError } from './report-filters';
import { reportFallbackName, reportPath } from './reports-api';

const G = '0190a000-0000-7000-8000-0000000000b1';

describe('reportPath', () => {
  it('builds the roster query: default status and no group are not sent', () => {
    expect(reportPath({ report: 'students', status: 'active', groupId: null }, 'xlsx')).toBe(
      '/reports/students?format=xlsx',
    );
    expect(reportPath({ report: 'students', status: 'all', groupId: G }, 'csv')).toBe(
      `/reports/students?format=csv&status=all&groupId=${G}`,
    );
  });

  it('sends the attendance range, view and group', () => {
    expect(
      reportPath(
        { report: 'attendance', from: '2026-11-01', to: '2026-11-11', view: 'summary', groupId: G },
        'xlsx',
      ),
    ).toBe(
      `/reports/attendance?format=xlsx&from=2026-11-01&to=2026-11-11&view=summary&groupId=${G}`,
    );
  });

  it('sends the payment method and voided payments only when chosen', () => {
    const base = { report: 'payments', from: '2026-11-01', to: '2026-11-11' } as const;
    expect(reportPath({ ...base, method: 'ALL', includeVoided: false }, 'csv')).toBe(
      '/reports/payments?format=csv&from=2026-11-01&to=2026-11-11',
    );
    expect(reportPath({ ...base, method: 'YAPE', includeVoided: true }, 'xlsx')).toBe(
      '/reports/payments?format=xlsx&from=2026-11-01&to=2026-11-11&method=YAPE&includeVoided=true',
    );
  });

  it('asks the overdue list only for the format (as of today)', () => {
    expect(reportPath({ report: 'overdue' }, 'csv')).toBe('/reports/overdue?format=csv');
  });

  it('has a Spanish fallback file name', () => {
    expect(reportFallbackName('students', 'xlsx', '2026-11-11')).toBe(
      'padron-alumnos-2026-11-11.xlsx',
    );
  });
});

describe('report ranges', () => {
  it('starts on the 1st of the month and ends today', () => {
    expect(monthStart('2026-11-11')).toBe('2026-11-01');
    expect(defaultRange('2026-11-11')).toEqual({ from: '2026-11-01', to: '2026-11-11' });
    expect(lastDays('2026-11-11', 7)).toEqual({ from: '2026-11-05', to: '2026-11-11' });
  });

  it('mirrors the API checks in Spanish (complete, ordered, max days)', () => {
    expect(rangeError('2026-11-01', '2026-11-11', 92)).toBeNull();
    expect(rangeError('', '2026-11-11', 92)).toBe('Elige las dos fechas.');
    expect(rangeError('2026-11-12', '2026-11-11', 92)).toMatch(/posterior/);
    expect(rangeError('2026-08-01', '2026-11-01', 92)).toBe(
      'El rango puede cubrir como máximo 92 días.',
    );
    expect(rangeError('2026-08-02', '2026-11-01', 92)).toBeNull();
  });
});

describe('downloadFilename', () => {
  it('takes the name of Content-Disposition and keeps only safe characters', () => {
    expect(downloadFilename('attachment; filename="pagos-2026-11-01_2026-11-11.csv"', 'x')).toBe(
      'pagos-2026-11-01_2026-11-11.csv',
    );
    expect(downloadFilename('attachment; filename="../../etc/passwd"', 'x.csv')).toBe('etc_passwd');
    expect(downloadFilename('attachment; filename="a b<script>.csv"', 'x')).toBe('a_b_script_.csv');
  });

  it('falls back when the header is missing or empty', () => {
    expect(downloadFilename(null, 'morosidad-2026-11-11.xlsx')).toBe('morosidad-2026-11-11.xlsx');
    expect(downloadFilename('attachment; filename=""', 'f.csv')).toBe('f.csv');
    expect(downloadFilename(`attachment; filename="${'a'.repeat(200)}"`, 'f.csv')).toBe('f.csv');
  });
});
