import { describe, expect, it } from 'vitest';
import {
  CatalogPayloadSchema,
  catalogEntriesOn,
  catalogOfferOf,
  catalogPriceOn,
  catalogSigningMessage,
  catalogTotalCents,
  catalogTrialLimit,
  formatCatalog,
  parseCatalog,
  scheduledPricesAfter,
  verifyCatalogSignature,
} from './catalog.js';
import { parseLicense } from './license.js';
import { PLAN_CATALOG } from './subscription.js';

/**
 * B30 · sample signed by the Panel Acadexy test suite (`@acp/contracts` fixtures/catalog/sample.json,
 * THROWAWAY key: only its public half exists). Básico: limit 100 and a price change on 2027-01-01.
 */
const SAMPLE = {
  publicKey: 'VTPJOnJWyhgxdVIzjm1wTpz2QhaliRpHFMJO-0yWF0w',
  token:
    'ACAT1.eyJ2IjoxLCJjYXRhbG9nVmVyc2lvbiI6MywiaXNzdWVkQXQiOiIyMDI2LTExLTI4VDE1OjAwOjAwLjAwMFoiLCJjdXJyZW5jeSI6IlBFTiIsInByaWNlc0luY2x1ZGVJZ3YiOmZhbHNlLCJpZ3ZQZXJjZW50IjoxOCwicGxhbnMiOlt7InBsYW4iOiJCQVNJQyIsIm5hbWUiOiJCw6FzaWNvIiwic3R1ZGVudExpbWl0IjoxMDAsInByaWNlcyI6W3sicGVyaW9kIjoiTU9OVEhMWSIsImFtb3VudENlbnRzIjo3OTAwLCJ2YWxpZEZyb20iOiIyMDI2LTExLTAxIiwidmFsaWRUbyI6IjIwMjctMDEtMDEifSx7InBlcmlvZCI6Ik1PTlRITFkiLCJhbW91bnRDZW50cyI6ODkwMCwidmFsaWRGcm9tIjoiMjAyNy0wMS0wMSIsInZhbGlkVG8iOm51bGx9LHsicGVyaW9kIjoiQU5OVUFMIiwiYW1vdW50Q2VudHMiOjc5MDAwLCJ2YWxpZEZyb20iOiIyMDI2LTExLTAxIiwidmFsaWRUbyI6IjIwMjctMDEtMDEifSx7InBlcmlvZCI6IkFOTlVBTCIsImFtb3VudENlbnRzIjo4OTAwMCwidmFsaWRGcm9tIjoiMjAyNy0wMS0wMSIsInZhbGlkVG8iOm51bGx9XX0seyJwbGFuIjoiU1RBTkRBUkQiLCJuYW1lIjoiRXN0w6FuZGFyIiwic3R1ZGVudExpbWl0IjoyNTAsInByaWNlcyI6W3sicGVyaW9kIjoiTU9OVEhMWSIsImFtb3VudENlbnRzIjoxMjkwMCwidmFsaWRGcm9tIjoiMjAyNi0xMS0wMSIsInZhbGlkVG8iOm51bGx9LHsicGVyaW9kIjoiQU5OVUFMIiwiYW1vdW50Q2VudHMiOjEyOTAwMCwidmFsaWRGcm9tIjoiMjAyNi0xMS0wMSIsInZhbGlkVG8iOm51bGx9XX0seyJwbGFuIjoiTVVMVElTSVRFIiwibmFtZSI6IklsaW1pdGFkbyIsInN0dWRlbnRMaW1pdCI6bnVsbCwicHJpY2VzIjpbeyJwZXJpb2QiOiJNT05USExZIiwiYW1vdW50Q2VudHMiOjE5OTAwLCJ2YWxpZEZyb20iOiIyMDI2LTExLTAxIiwidmFsaWRUbyI6bnVsbH0seyJwZXJpb2QiOiJBTk5VQUwiLCJhbW91bnRDZW50cyI6MTk5MDAwLCJ2YWxpZEZyb20iOiIyMDI2LTExLTAxIiwidmFsaWRUbyI6bnVsbH1dfV19.loGRxOx8QvFUkuCTTLinCD87qqBuBs9okdC1MqUm9uO71vTWJBa3TLfe0aSoxiGHxYu-vdzKZ6dJ7m2oq3-yDA',
};
const LICENSE_TOKEN =
  'ALQL1.eyJ2IjoxLCJsaWNlbnNlSWQiOiIwMTkzYjdhMi03ZjQxLTdhNWQtOGM0My02ZThmOWEwYjFjMjMiLCJpbnN0YW5jZUlkIjoiYWNhZGVtaWEtbG9zLWFuZGVzIiwiYWNhZGVteU5hbWUiOiJBY2FkZW1pYSBEZXBvcnRpdmEgTG9zIEFuZGVzIiwicGxhbiI6IlNUQU5EQVJEIiwic3R1ZGVudExpbWl0IjoyNTAsInBlcmlvZCI6IkFOTlVBTCIsInN0YXJ0c0F0IjoiMjAyNi0xMi0wMSIsInBhaWRVbnRpbCI6IjIwMjctMTEtMzAiLCJncmFjZURheXMiOjcsImlzc3VlZEF0IjoiMjAyNi0xMS0yN1QxODowMDowMC4wMDBaIiwiY3VzdG9tZXJEb2N1bWVudCI6eyJ0eXBlIjoiRE5JIiwibnVtYmVyIjoiOTkwMDAwMDEifX0.QBU76MH01q5IDQ9eQgzZsEYrMPI83mq-LQ21MR1Vg3U44wVe63ReX3CEmHLvuD363dVEvZxdpXqpvrIL4AkKAg';

describe('ACAT1 catalog (B30, contract 1.1.0 of the panel)', () => {
  it('parses and verifies the panel sample; a forged payload fails', async () => {
    const parsed = parseCatalog(SAMPLE.token);
    if (!parsed) throw new Error('sample must parse');
    expect(parsed.payload.catalogVersion).toBe(3);
    expect(await verifyCatalogSignature(parsed, SAMPLE.publicKey)).toBe(true);
    const cheaper = structuredClone(parsed.payload);
    const first = cheaper.plans[0]?.prices[0];
    if (first) first.amountCents = 100;
    expect(
      await verifyCatalogSignature(
        { ...parsed, message: catalogSigningMessage(cheaper) },
        SAMPLE.publicKey,
      ),
    ).toBe(false);
    expect(await verifyCatalogSignature(parsed, 'A'.repeat(43))).toBe(false);
    const signature = SAMPLE.token.split('.')[2] ?? '';
    expect(formatCatalog(parsed.payload, signature)).toBe(SAMPLE.token);
  });

  it('never confuses a catalog with a license; rejects malformed or oversized text', () => {
    expect(parseCatalog(LICENSE_TOKEN)).toBeNull();
    expect(parseLicense(SAMPLE.token)).toBeNull();
    expect(parseCatalog('ACAT1.abc.def')).toBeNull();
    expect(parseCatalog('x'.repeat(20_000))).toBeNull();
  });

  it('gives the PLAN_CATALOG shape for a Lima date (validTo exclusive) and the scheduled changes', () => {
    const payload = parseCatalog(SAMPLE.token)?.payload;
    if (!payload) throw new Error('sample must parse');
    // B36: the sample is a catalog before IGV (pricesIncludeIgv false): shown WITH IGV.
    expect(payload.pricesIncludeIgv).toBe(false);
    const before = catalogEntriesOn(payload, '2026-12-31');
    expect(before[0]).toEqual({
      plan: 'BASIC',
      name: 'Básico',
      studentLimit: 100,
      monthlyPrice: '93.22',
      annualPrice: '932.20',
    });
    expect(catalogEntriesOn(payload, '2027-01-01')[0]?.monthlyPrice).toBe('105.02');
    expect(before.map((e) => e.plan)).toEqual(PLAN_CATALOG.map((e) => e.plan));
    expect(scheduledPricesAfter(payload, '2026-12-31')).toEqual([
      { plan: 'BASIC', period: 'MONTHLY', price: '105.02', validFrom: '2027-01-01' },
      { plan: 'BASIC', period: 'ANNUAL', price: '1050.20', validFrom: '2027-01-01' },
    ]);
    expect(scheduledPricesAfter(payload, '2027-01-01')).toEqual([]);
    expect(catalogTrialLimit(payload)).toBe(100);
    expect(catalogPriceOn(payload.plans[0]?.prices ?? [], 'ANNUAL', '2026-10-31')).toBeNull();
  });

  it('B36: a catalog of totals (pricesIncludeIgv true, panel PB13) is shown as it comes', () => {
    const payload = parseCatalog(SAMPLE.token)?.payload;
    if (!payload) throw new Error('sample must parse');
    const totals = {
      ...payload,
      pricesIncludeIgv: true,
      plans: payload.plans.map((p) => ({
        ...p,
        prices: p.prices.map((x) => ({
          ...x,
          amountCents: x.period === 'MONTHLY' ? 6_900 : 69_000,
        })),
      })),
    };
    expect(CatalogPayloadSchema.safeParse(totals).success).toBe(true);
    expect(catalogEntriesOn(totals, '2026-12-31')[0]).toMatchObject({
      monthlyPrice: '69.00',
      annualPrice: '690.00',
    });
    expect(catalogTotalCents({ pricesIncludeIgv: false }, 5_847)).toBe(6_899);
    expect(catalogTotalCents({ pricesIncludeIgv: true }, 6_900)).toBe(6_900);
    // Contract 1.5.0: the "Academias Fundadoras" offer with its real counter.
    const offerPrices = (['BASIC', 'STANDARD', 'MULTISITE'] as const).flatMap((plan, i) => [
      { plan, period: 'MONTHLY' as const, amountCents: [6_900, 11_900, 17_900][i] as number },
      { plan, period: 'ANNUAL' as const, amountCents: [69_000, 119_000, 179_000][i] as number },
    ]);
    const offer = {
      code: 'FOUNDERS' as const,
      label: 'Academias Fundadoras',
      slots: 10,
      taken: 3,
      months: 12,
      prices: offerPrices,
    };
    expect(CatalogPayloadSchema.safeParse({ ...totals, offer }).success).toBe(true);
    expect(
      CatalogPayloadSchema.safeParse({ ...totals, offer: { ...offer, taken: 11 } }).success,
    ).toBe(false);
    expect(catalogOfferOf({ ...totals, offer })).toEqual({
      code: 'FOUNDERS',
      label: 'Academias Fundadoras',
      slots: 10,
      taken: 3,
      remaining: 7,
      months: 12,
      prices: [
        { plan: 'BASIC', monthlyPrice: '69.00', annualPrice: '690.00' },
        { plan: 'STANDARD', monthlyPrice: '119.00', annualPrice: '1190.00' },
        { plan: 'MULTISITE', monthlyPrice: '179.00', annualPrice: '1790.00' },
      ],
    });
    // Sold out or absent: nothing to show (the counter is never invented).
    expect(catalogOfferOf({ ...totals, offer: { ...offer, taken: 10 } })).toBeNull();
    expect(catalogOfferOf(totals)).toBeNull();
    expect(CatalogPayloadSchema.safeParse({ ...payload, pricesIncludeIgv: 'si' }).success).toBe(
      false,
    );
  });

  it('needs every plan in order and every period', () => {
    const payload = parseCatalog(SAMPLE.token)?.payload;
    if (!payload) throw new Error('sample must parse');
    const swapped = { ...payload, plans: [payload.plans[1], payload.plans[0], payload.plans[2]] };
    expect(CatalogPayloadSchema.safeParse(swapped).success).toBe(false);
    expect(CatalogPayloadSchema.safeParse({ ...payload, extra: 1 }).success).toBe(false);
  });
});
