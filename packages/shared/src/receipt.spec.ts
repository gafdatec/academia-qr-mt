import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  openReceipt,
  parseReceiptEntry,
  RECEIPT_ENTRY_MAX_LENGTH,
  type ReceiptEntry,
  ReceiptError,
  type ReceiptLookup,
  type ReceiptPayload,
  ReceiptPayloadSchema,
  receiptKvKey,
  receiptTypeOfSeries,
  sealReceipt,
} from './receipt.js';

interface ReceiptFixture {
  pepper: string;
  ivHex: string;
  kvKey: string;
  lookup: ReceiptLookup;
  payload: ReceiptPayload;
  entry: ReceiptEntry;
}
/**
 * B33 · golden sample sealed by the Panel Acadexy (`@acp/contracts` fixtures/receipt/sample.json,
 * TEST ONLY: fixed pepper and IV). academia-qr must open it to the same payload.
 */
const sample = JSON.parse(
  readFileSync(join(import.meta.dirname, 'receipt.sample.json'), 'utf8'),
) as ReceiptFixture;
const RUC = sample.payload.issuer.ruc;
const iv = Uint8Array.from(Buffer.from(sample.ivHex, 'hex'));
const OTHER_PEPPER = `${'B'.repeat(42)}A`;

describe('acadexy.receipt/1 (B33, copy of the panel contract 1.4.0)', () => {
  it('seals the golden sample byte for byte (academia-qr B33 opens the same entry)', async () => {
    const entry = await sealReceipt({ pepper: sample.pepper, payload: sample.payload, iv });
    expect(entry).toEqual(sample.entry);
    expect(receiptKvKey('PRODUCTION', entry.id)).toBe(sample.kvKey);
    expect(receiptKvKey('BETA', entry.id)).toBe(`receipt-beta:${entry.id}`);
  });

  it('opens with the lookup the buyer types', async () => {
    const entry = parseReceiptEntry(JSON.stringify(sample.entry));
    expect(entry).not.toBeNull();
    const payload = await openReceipt(entry as ReceiptEntry, {
      pepper: sample.pepper,
      issuerRuc: RUC,
      lookup: sample.lookup,
    });
    expect(payload).toEqual(sample.payload);
  });

  it.each([
    ['series', { series: 'B002' }],
    ['number', { number: 13 }],
    ['date', { issueDate: '2026-12-05' }],
    ['total', { totalCents: 11001 }],
    ['document', { customerDocument: '99000003' }],
  ])('a wrong %s cannot open it', async (_, change) => {
    await expect(
      openReceipt(sample.entry, {
        pepper: sample.pepper,
        issuerRuc: RUC,
        lookup: { ...sample.lookup, ...change },
      }),
    ).rejects.toEqual(new ReceiptError('DECRYPT'));
  });

  it('needs the same pepper and issuer', async () => {
    const lookup = sample.lookup;
    await expect(
      openReceipt(sample.entry, { pepper: OTHER_PEPPER, issuerRuc: RUC, lookup }),
    ).rejects.toEqual(new ReceiptError('DECRYPT'));
    await expect(
      openReceipt(sample.entry, { pepper: sample.pepper, issuerRuc: '20100000001', lookup }),
    ).rejects.toEqual(new ReceiptError('DECRYPT'));
    await expect(
      openReceipt(sample.entry, { pepper: 'short', issuerRuc: RUC, lookup }),
    ).rejects.toEqual(new ReceiptError('PEPPER'));
  });

  it('detects a tampered entry or environment', async () => {
    const ct = sample.entry.ct;
    const flipped = `${ct.slice(0, 10)}${ct[10] === 'A' ? 'B' : 'A'}${ct.slice(11)}`;
    const input = { pepper: sample.pepper, issuerRuc: RUC, lookup: sample.lookup };
    await expect(openReceipt({ ...sample.entry, ct: flipped }, input)).rejects.toEqual(
      new ReceiptError('DECRYPT'),
    );
    await expect(openReceipt({ ...sample.entry, environment: 'BETA' }, input)).rejects.toEqual(
      new ReceiptError('DECRYPT'),
    );
  });

  it('parses entries strictly', () => {
    expect(parseReceiptEntry('nope')).toBeNull();
    expect(parseReceiptEntry(JSON.stringify({ ...sample.entry, extra: 1 }))).toBeNull();
    expect(parseReceiptEntry('x'.repeat(RECEIPT_ENTRY_MAX_LENGTH + 1))).toBeNull();
  });

  it('refuses payloads that break the rules', async () => {
    const bad = [
      { ...sample.payload, type: '01' },
      { ...sample.payload, reference: { series: 'B001', number: 1 } },
      { ...sample.payload, customerDocument: 'abc' },
      { ...sample.payload, extra: true },
    ];
    for (const payload of bad) {
      expect(ReceiptPayloadSchema.safeParse(payload).success).toBe(false);
      await expect(
        sealReceipt({ pepper: sample.pepper, payload: payload as ReceiptPayload }),
      ).rejects.toEqual(new ReceiptError('PAYLOAD'));
    }
  });

  it('knows the type of each series', () => {
    expect(receiptTypeOfSeries('F001')).toBe('01');
    expect(receiptTypeOfSeries('B001')).toBe('03');
    expect(receiptTypeOfSeries('FC01')).toBe('07');
    expect(receiptTypeOfSeries('BC01')).toBe('07');
    expect(receiptTypeOfSeries('E001')).toBeNull();
    expect(receiptTypeOfSeries('f001')).toBeNull();
  });
});
