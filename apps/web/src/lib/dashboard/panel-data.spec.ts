import { describe, expect, it } from 'vitest';
import { DASHBOARD, EMPTY_DASHBOARD } from '@/test/dashboard-fixtures';
import {
  countTrend,
  formatMonth,
  formatRate,
  hasExpectedClasses,
  hasIncome,
  hasMovements,
  heatmapGrid,
  heatStep,
  moneyTrend,
  rateTrend,
  shares,
  sortOccupancy,
} from './panel-data';

describe('KPI trends (F34)', () => {
  it('counts: difference and percentage against the previous period', () => {
    expect(countTrend(52, 50)).toEqual({
      direction: 'up',
      text: '+2 (4 %)',
      spoken: 'subió 2 (4 %)',
    });
    expect(countTrend(3, 5).direction).toBe('down');
    expect(countTrend(3, 5).text).toBe('-2 (40 %)');
    expect(countTrend(4, 0).text).toBe('+4'); // nothing before: no percentage
    expect(countTrend(7, 7)).toMatchObject({ direction: 'flat', text: 'Sin cambios' });
  });

  it('rates: percentage points, and no trend when a period had no classes', () => {
    expect(rateTrend(90, 88.5)?.text).toBe('+1.5 pts');
    expect(rateTrend(80, 88.5)?.spoken).toBe('bajó 8.5 puntos');
    expect(rateTrend(null, 80)).toBeNull();
    expect(rateTrend(80, null)).toBeNull();
    expect(rateTrend(80.04, 80)?.direction).toBe('flat');
  });

  it('money: percentage in integer cents, the amount when the previous period was 0', () => {
    expect(moneyTrend('3250.50', '3000.00').text).toBe('+8.4 %');
    expect(moneyTrend('2700.00', '3000.00').text).toBe('-10.0 %');
    expect(moneyTrend('150.00', '0.00').text).toMatch(/^\+S\/\s150\.00$/);
    expect(moneyTrend('0.10', '0.1').direction).toBe('flat');
  });

  it('formats rates and months in Spanish (Peru)', () => {
    expect(formatRate(88.5)).toBe('88.5 %');
    expect(formatRate(null)).toBe('—');
    expect(formatMonth('2026-11').toLowerCase()).toBe('nov');
    expect(formatMonth('2026-01', true)).toBe('enero de 2026');
  });
});

describe('empty states and chart data', () => {
  it('tells charts with something to draw from empty ones', () => {
    expect(hasIncome(DASHBOARD.incomeByMonth)).toBe(true);
    expect(hasIncome(EMPTY_DASHBOARD.incomeByMonth)).toBe(false);
    expect(hasExpectedClasses(EMPTY_DASHBOARD.attendanceDaily)).toBe(false);
    expect(hasMovements(EMPTY_DASHBOARD.movements)).toBe(false);
    expect(heatmapGrid([])).toBeNull();
  });

  it('payment shares add up to 100', () => {
    expect(shares([40, 8, 4])).toEqual([77, 15, 8]);
    expect(shares([1, 1, 1]).reduce((a, b) => a + b, 0)).toBe(100);
    expect(shares([0, 0, 0])).toEqual([0, 0, 0]);
  });

  it('heatmap: only the hours in use, weekday rows from Monday', () => {
    const grid = heatmapGrid(DASHBOARD.heatmap);
    expect(grid?.hours).toEqual([16, 17, 18]);
    expect(grid?.cells[0]).toEqual([12, 20, 0]);
    expect(grid?.cells[2]).toEqual([0, 0, 5]);
    expect(grid?.max).toBe(20);
    expect([0, 1, 4, 10, 20].map((n) => heatStep(n, 20))).toEqual([0, 1, 1, 3, 5]);
  });

  it('occupancy: fullest first, groups without capacity last', () => {
    expect(sortOccupancy(DASHBOARD.occupancy).map((row) => row.name)).toEqual([
      'Sub-13',
      'Sub-11',
      'Arqueros',
    ]);
  });
});
