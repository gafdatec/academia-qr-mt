import { describe, expect, it } from 'vitest';
import { heatmapFrom, months12, periodRange } from './dashboard-period.js';

describe('dashboard-period', () => {
  it('today: the day and the day before', () => {
    expect(periodRange('2026-03-10', 'today')).toEqual({
      from: '2026-03-10',
      to: '2026-03-10',
      previousFrom: '2026-03-09',
      previousTo: '2026-03-09',
    });
  });

  it('7d and 30d: equally long previous range right before', () => {
    expect(periodRange('2026-03-10', '7d')).toEqual({
      from: '2026-03-04',
      to: '2026-03-10',
      previousFrom: '2026-02-25',
      previousTo: '2026-03-03',
    });
    expect(periodRange('2026-03-10', '30d')).toEqual({
      from: '2026-02-09',
      to: '2026-03-10',
      previousFrom: '2026-01-10',
      previousTo: '2026-02-08',
    });
  });

  it('12m: from the 1st of the month 11 months back; previous is a year earlier', () => {
    expect(periodRange('2026-03-10', '12m')).toEqual({
      from: '2025-04-01',
      to: '2026-03-10',
      previousFrom: '2024-04-01',
      previousTo: '2025-03-31',
    });
    expect(periodRange('2026-12-31', '12m').from).toBe('2026-01-01');
    expect(periodRange('2024-02-29', '12m').from).toBe('2023-03-01');
  });

  it('months12: 12 months ending with the month of the date, across years', () => {
    const m = months12('2026-03-10');
    expect(m).toHaveLength(12);
    expect(m[0]).toBe('2025-04');
    expect(m[11]).toBe('2026-03');
    expect(months12('2026-12-04')[0]).toBe('2026-01');
  });

  it('heatmapFrom: at least 30 days', () => {
    expect(heatmapFrom('2026-03-10', 'today')).toBe('2026-02-09');
    expect(heatmapFrom('2026-03-10', '7d')).toBe('2026-02-09');
    expect(heatmapFrom('2026-03-10', '30d')).toBe('2026-02-09');
    expect(heatmapFrom('2026-03-10', '12m')).toBe('2025-04-01');
  });
});
