import { describe, expect, it } from 'vitest';
import { centsToMoney, MoneySchema, moneyToCents } from './money.js';

describe('money', () => {
  it('converts exactly between strings and cents', () => {
    expect(moneyToCents('120')).toBe(12000);
    expect(moneyToCents('120.5')).toBe(12050);
    expect(moneyToCents('0.07')).toBe(7);
    expect(moneyToCents('99999.99')).toBe(9_999_999);
    expect(centsToMoney(12050)).toBe('120.50');
    expect(centsToMoney(7)).toBe('0.07');
    expect(centsToMoney(0)).toBe('0.00');
  });

  it('normalizes valid amounts to two decimals', () => {
    expect(MoneySchema.parse(' 80 ')).toBe('80.00');
    expect(MoneySchema.parse('80.5')).toBe('80.50');
    expect(MoneySchema.parse('0')).toBe('0.00');
  });

  it('rejects numbers, negatives, 3 decimals, leading zeros and huge amounts', () => {
    for (const bad of [80, '-1', '1.234', '01', '100000', '1e3', '', '1.', '.5', 'NaN']) {
      expect(MoneySchema.safeParse(bad).success, String(bad)).toBe(false);
    }
  });
});
