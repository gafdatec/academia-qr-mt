import { describe, expect, it } from 'vitest';
import {
  formatCount,
  formatLongDate,
  formatMoney,
  formatRelative,
  formatShortWeekday,
} from './format';

describe('format (es-PE)', () => {
  it('formats soles from money strings without floats in the API contract', () => {
    expect(formatMoney('1234.50')).toMatch(/^S\/\s?1,234\.50$/);
    expect(formatMoney('0.05')).toMatch(/^S\/\s?0\.05$/);
    expect(formatCount(12345)).toBe('12,345');
  });

  it('keeps business dates on their calendar day', () => {
    expect(formatLongDate('2026-11-09')).toBe('lunes, 9 de noviembre');
    expect(formatShortWeekday('2026-11-08')).toBe('dom');
  });

  it('says how long ago something happened', () => {
    const now = new Date('2026-11-09T15:00:00Z');
    expect(formatRelative('2026-11-09T14:59:30Z', now)).toBe('hace un momento');
    expect(formatRelative('2026-11-09T14:55:00Z', now)).toBe('hace 5 minutos');
    expect(formatRelative('2026-11-08T15:00:00Z', now)).toBe('ayer');
  });
});
