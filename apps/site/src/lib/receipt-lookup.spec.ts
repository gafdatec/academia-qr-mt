import { describe, expect, it } from 'vitest';
import {
  normalizeDocument,
  parseFullNumber,
  parseTotalCents,
  printedNumber,
  type ReceiptView,
  readReceiptForm,
  receiptFileName,
  soles,
} from './receipt-lookup';

describe('receipt lookup form (B33)', () => {
  it('reads the series and number as printed or typed', () => {
    expect(parseFullNumber('B001-00000012')).toEqual({ series: 'B001', number: 12 });
    expect(parseFullNumber(' b001 - 12 ')).toEqual({ series: 'B001', number: 12 });
    expect(parseFullNumber('FC01 3')).toEqual({ series: 'FC01', number: 3 });
    expect(parseFullNumber('E001-10')).toBeNull();
    expect(parseFullNumber('B001-0')).toBeNull();
    expect(parseFullNumber('B001')).toBeNull();
  });

  it('turns the total into cents without floats', () => {
    expect(parseTotalCents('110')).toBe(11000);
    expect(parseTotalCents('110.5')).toBe(11050);
    expect(parseTotalCents('S/ 1,234.56')).toBe(123456);
    expect(parseTotalCents('0.29')).toBe(29);
    expect(parseTotalCents('110.555')).toBeNull();
    expect(parseTotalCents('-5')).toBeNull();
    expect(parseTotalCents('0')).toBeNull();
  });

  it('builds the exact lookup or says which fields are wrong', () => {
    expect(
      readReceiptForm({
        fullNumber: 'B001-12',
        issueDate: '2026-12-04',
        total: '110.00',
        document: '99 000 002',
      }),
    ).toEqual({
      ok: true,
      lookup: {
        series: 'B001',
        number: 12,
        issueDate: '2026-12-04',
        totalCents: 11000,
        customerDocument: '99000002',
      },
    });
    const bad = readReceiptForm({ fullNumber: 'x', issueDate: '', total: 'diez', document: '12' });
    expect(bad.ok).toBe(false);
    expect(Object.keys(bad.ok ? {} : bad.errors).sort()).toEqual([
      'document',
      'fullNumber',
      'issueDate',
      'total',
    ]);
    expect(normalizeDocument('20.612.538-086')).toBe('20612538086');
  });

  it('formats like the printed document', () => {
    expect(printedNumber('B001', 12)).toBe('B001-00000012');
    expect(soles(123456)).toBe('S/ 1,234.56');
    const r = {
      issuer: { ruc: '20612538086' },
      type: '03',
      series: 'B001',
      number: 12,
    } as ReceiptView;
    expect(receiptFileName(r, 'pdf')).toBe('20612538086-03-B001-12.pdf');
    expect(receiptFileName(r, 'cdr')).toBe('R-20612538086-03-B001-12.xml');
  });
});
