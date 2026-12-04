import {
  bytesToBase64Url,
  RECEIPT_VERSION,
  type ReceiptPayload,
  receiptKvKey,
  sealReceipt,
} from '@alq/shared';
import { describe, expect, it, vi } from 'vitest';
import { handleReceiptLookup, NOT_FOUND_MESSAGE, RECEIPT_LOOKUP_MAX_BYTES } from './comprobantes';

const PEPPER = `${'P'.repeat(42)}A`;
const ORIGIN = 'https://acadexy.app';
const enc = (t: string) => bytesToBase64Url(new TextEncoder().encode(t));
const payload = (over: Partial<ReceiptPayload> = {}): ReceiptPayload => ({
  v: RECEIPT_VERSION,
  environment: 'PRODUCTION',
  issuer: { ruc: '20612538086', name: 'GAFDA E.I.R.L.' },
  type: '03',
  series: 'B001',
  number: 12,
  issueDate: '2026-12-04',
  currency: 'PEN',
  amountCents: 9322,
  igvCents: 1678,
  totalCents: 11000,
  customerDocumentType: 'DNI',
  customerDocument: '99000002',
  customerName: 'Lucía Ñahui Torres',
  description: 'Suscripción al plan Básico (mensual) de Acadexy',
  status: 'ACCEPTED',
  cancelledBy: null,
  reference: null,
  publishedAt: '2026-12-04T15:00:00.000Z',
  availableUntil: '2028-01-03',
  files: { pdf: enc('%PDF-1.7'), xml: enc('<Invoice/>'), cdr: enc('<ApplicationResponse/>') },
  ...over,
});
const LOOKUP = {
  series: 'B001',
  number: 12,
  issueDate: '2026-12-04',
  totalCents: 11000,
  customerDocument: '99000002',
};

async function kvWith(...docs: ReceiptPayload[]) {
  const store = new Map<string, string>();
  for (const p of docs) {
    const entry = await sealReceipt({ pepper: PEPPER, payload: p });
    store.set(receiptKvKey(p.environment, entry.id), JSON.stringify(entry));
  }
  return { store, kv: { get: vi.fn(async (k: string) => store.get(k) ?? null) } };
}
const env = (kv: { get(k: string): Promise<string | null> }) => ({
  RECEIPT_KV: kv,
  RECEIPT_PEPPER: PEPPER,
  ALLOWED_ORIGINS: `${ORIGIN},https://www.acadexy.app`,
});
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://acadexy.app/api/comprobantes', {
    method: 'POST',
    headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

describe('POST /api/comprobantes (B33)', () => {
  it('answers the document and its files to the buyer who knows the four fields', async () => {
    const { kv } = await kvWith(payload());
    const res = await handleReceiptLookup(post(LOOKUP), env(kv));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    const body = (await res.json()) as { ok: boolean; receipt: Record<string, unknown> };
    expect(body.ok).toBe(true);
    expect(body.receipt).toMatchObject({
      series: 'B001',
      number: 12,
      customerName: 'Lucía Ñahui Torres',
    });
    expect(body.receipt).not.toHaveProperty('customerDocument');
    expect(body.receipt).not.toHaveProperty('v');
  });

  it('gives the same 404 for a wrong field as for a missing document', async () => {
    const { kv } = await kvWith(payload());
    for (const wrong of [
      { ...LOOKUP, customerDocument: '99000003' },
      { ...LOOKUP, totalCents: 11001 },
      { ...LOOKUP, issueDate: '2026-12-05' },
      { ...LOOKUP, number: 13 },
    ]) {
      const res = await handleReceiptLookup(post(wrong), env(kv));
      expect(res.status).toBe(404);
      expect(((await res.json()) as { message: string }).message).toBe(NOT_FOUND_MESSAGE);
    }
  });

  it('prefers the PRODUCTION copy and falls back to the beta one', async () => {
    const beta = payload({ environment: 'BETA', availableUntil: '2026-12-11' });
    const onlyBeta = await kvWith(beta);
    const res = await handleReceiptLookup(post(LOOKUP), env(onlyBeta.kv));
    expect(((await res.json()) as { receipt: { environment: string } }).receipt.environment).toBe(
      'BETA',
    );
    const both = await kvWith(beta, payload());
    const res2 = await handleReceiptLookup(post(LOOKUP), env(both.kv));
    expect(((await res2.json()) as { receipt: { environment: string } }).receipt.environment).toBe(
      'PRODUCTION',
    );
  });

  it('refuses other origins, methods, formats and oversized or invalid bodies', async () => {
    const { kv } = await kvWith(payload());
    expect(
      (await handleReceiptLookup(post(LOOKUP, { Origin: 'https://evil.example' }), env(kv))).status,
    ).toBe(403);
    const noOrigin = new Request('https://acadexy.app/api/comprobantes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(LOOKUP),
    });
    expect((await handleReceiptLookup(noOrigin, env(kv))).status).toBe(403);
    expect(
      (await handleReceiptLookup(new Request('https://acadexy.app/api/comprobantes'), env(kv)))
        .status,
    ).toBe(405);
    expect(
      (await handleReceiptLookup(post(LOOKUP, { 'Content-Type': 'text/plain' }), env(kv))).status,
    ).toBe(415);
    const big = { ...LOOKUP, pad: 'x'.repeat(RECEIPT_LOOKUP_MAX_BYTES) };
    expect((await handleReceiptLookup(post(big), env(kv))).status).toBe(413);
    expect((await handleReceiptLookup(post('{nope'), env(kv))).status).toBe(400);
    const bad = await handleReceiptLookup(post({ ...LOOKUP, series: 'X1', extra: 1 }), env(kv));
    expect(bad.status).toBe(400);
    const text = JSON.stringify(await bad.json());
    expect(text).not.toContain('X1');
    expect(kv.get).not.toHaveBeenCalled();
  });

  it('is unavailable without its configuration and never leaks KV errors', async () => {
    const { kv } = await kvWith(payload());
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(
      (await handleReceiptLookup(post(LOOKUP), { ...env(kv), RECEIPT_PEPPER: '' })).status,
    ).toBe(503);
    expect(
      (await handleReceiptLookup(post(LOOKUP), { ...env(kv), RECEIPT_KV: undefined })).status,
    ).toBe(503);
    expect(
      (await handleReceiptLookup(post(LOOKUP), { ...env(kv), RECEIPT_PEPPER: 'short' })).status,
    ).toBe(503);
    const broken = { get: async () => Promise.reject(new Error('kv down 99000002')) };
    const res = await handleReceiptLookup(post(LOOKUP), env(broken));
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toContain('99000002');
    expect(log.mock.calls.flat().join(' ')).not.toMatch(/99000002|B001|11000/);
  });

  it('logs only outcomes, never the lookup', async () => {
    const { kv } = await kvWith(payload());
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await handleReceiptLookup(post(LOOKUP), env(kv));
    await handleReceiptLookup(post({ ...LOOKUP, number: 99 }), env(kv));
    expect(log.mock.calls.flat().join(' ')).toBe(
      'comprobantes: found PRODUCTION comprobantes: not found',
    );
  });
});
