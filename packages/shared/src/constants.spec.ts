import { describe, expect, it } from 'vitest';
import { API_PREFIX, APP_TIMEZONE, CURRENCY, QR_PREFIX } from './constants.js';

describe('shared constants', () => {
  it('uses the Lima business timezone and PEN currency', () => {
    expect(APP_TIMEZONE).toBe('America/Lima');
    expect(CURRENCY).toBe('PEN');
  });

  it('defines the QR prefix and API prefix', () => {
    expect(QR_PREFIX).toBe('ALQR1');
    expect(API_PREFIX).toBe('/api/v1');
  });
});
