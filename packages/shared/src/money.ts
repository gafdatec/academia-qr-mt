import { z } from 'zod';

/** Largest amount accepted for a fee plan or a discount (S/ 99,999.99). */
export const MAX_AMOUNT_CENTS = 9_999_999;

const MONEY_PATTERN = /^(0|[1-9][0-9]{0,4})(\.[0-9]{1,2})?$/;

/**
 * Exact integer cents of a money string ("120", "120.5", "120.50" → 12050). Money is never
 * handled as a JS float: the API compares cents and stores the normalized string.
 */
export function moneyToCents(value: string): number {
  const [whole = '0', fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

/** Cents → normalized money string with two decimals (12050 → "120.50"). */
export function centsToMoney(cents: number): string {
  const whole = Math.trunc(cents / 100);
  const fraction = String(cents % 100).padStart(2, '0');
  return `${whole}.${fraction}`;
}

/**
 * Amount in soles as a STRING with up to 2 decimals, normalized to two ("80" → "80.00").
 * Numbers are rejected on purpose (no binary floating point in money).
 */
export const MoneySchema = z
  .string()
  .trim()
  .regex(MONEY_PATTERN, { message: 'must be an amount like 120.50 (max 2 decimals)' })
  .transform((value) => centsToMoney(moneyToCents(value)));
