import { parseCatalog } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { type CatalogEnv, catalogAnswer, handleCatalog } from './catalogo';

/** Sample of the Panel Acadexy (THROWAWAY key; Básico 100 alumnos, change on 2027-01-01). */
const PUBLIC_KEY = 'VTPJOnJWyhgxdVIzjm1wTpz2QhaliRpHFMJO-0yWF0w';
const TOKEN =
  'ACAT1.eyJ2IjoxLCJjYXRhbG9nVmVyc2lvbiI6MywiaXNzdWVkQXQiOiIyMDI2LTExLTI4VDE1OjAwOjAwLjAwMFoiLCJjdXJyZW5jeSI6IlBFTiIsInByaWNlc0luY2x1ZGVJZ3YiOmZhbHNlLCJpZ3ZQZXJjZW50IjoxOCwicGxhbnMiOlt7InBsYW4iOiJCQVNJQyIsIm5hbWUiOiJCw6FzaWNvIiwic3R1ZGVudExpbWl0IjoxMDAsInByaWNlcyI6W3sicGVyaW9kIjoiTU9OVEhMWSIsImFtb3VudENlbnRzIjo3OTAwLCJ2YWxpZEZyb20iOiIyMDI2LTExLTAxIiwidmFsaWRUbyI6IjIwMjctMDEtMDEifSx7InBlcmlvZCI6Ik1PTlRITFkiLCJhbW91bnRDZW50cyI6ODkwMCwidmFsaWRGcm9tIjoiMjAyNy0wMS0wMSIsInZhbGlkVG8iOm51bGx9LHsicGVyaW9kIjoiQU5OVUFMIiwiYW1vdW50Q2VudHMiOjc5MDAwLCJ2YWxpZEZyb20iOiIyMDI2LTExLTAxIiwidmFsaWRUbyI6IjIwMjctMDEtMDEifSx7InBlcmlvZCI6IkFOTlVBTCIsImFtb3VudENlbnRzIjo4OTAwMCwidmFsaWRGcm9tIjoiMjAyNy0wMS0wMSIsInZhbGlkVG8iOm51bGx9XX0seyJwbGFuIjoiU1RBTkRBUkQiLCJuYW1lIjoiRXN0w6FuZGFyIiwic3R1ZGVudExpbWl0IjoyNTAsInByaWNlcyI6W3sicGVyaW9kIjoiTU9OVEhMWSIsImFtb3VudENlbnRzIjoxMjkwMCwidmFsaWRGcm9tIjoiMjAyNi0xMS0wMSIsInZhbGlkVG8iOm51bGx9LHsicGVyaW9kIjoiQU5OVUFMIiwiYW1vdW50Q2VudHMiOjEyOTAwMCwidmFsaWRGcm9tIjoiMjAyNi0xMS0wMSIsInZhbGlkVG8iOm51bGx9XX0seyJwbGFuIjoiTVVMVElTSVRFIiwibmFtZSI6IklsaW1pdGFkbyIsInN0dWRlbnRMaW1pdCI6bnVsbCwicHJpY2VzIjpbeyJwZXJpb2QiOiJNT05USExZIiwiYW1vdW50Q2VudHMiOjE5OTAwLCJ2YWxpZEZyb20iOiIyMDI2LTExLTAxIiwidmFsaWRUbyI6bnVsbH0seyJwZXJpb2QiOiJBTk5VQUwiLCJhbW91bnRDZW50cyI6MTk5MDAwLCJ2YWxpZEZyb20iOiIyMDI2LTExLTAxIiwidmFsaWRUbyI6bnVsbH1dfV19.loGRxOx8QvFUkuCTTLinCD87qqBuBs9okdC1MqUm9uO71vTWJBa3TLfe0aSoxiGHxYu-vdzKZ6dJ7m2oq3-yDA';

const kv = (value: string | null) => ({
  get: async (key: string) => (key === 'catalog' ? value : null),
});
const env = (over: Partial<CatalogEnv> = {}): CatalogEnv => ({
  CATALOG_KV: kv(TOKEN),
  LICENSE_PUBLIC_KEY: PUBLIC_KEY,
  ...over,
});
const get = (e: CatalogEnv, now = new Date('2026-12-15T15:00:00Z'), method = 'GET') =>
  handleCatalog(new Request('https://acadexy.app/api/catalogo', { method }), e, now);

describe('GET /api/catalogo (B30)', () => {
  it('answers the checked catalog in force today (Lima), the scheduled change and the token', async () => {
    const res = await get(env());
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=300');
    const body = await res.json();
    expect(body).toMatchObject({
      ok: true,
      catalogVersion: 3,
      today: '2026-12-15',
      trialStudentLimit: 100,
      token: TOKEN,
    });
    expect(body.plans[0]).toEqual({
      plan: 'BASIC',
      name: 'Básico',
      studentLimit: 100,
      // B36: a catalog before IGV (panel before PB13) is answered WITH IGV.
      monthlyPrice: '93.22',
      annualPrice: '932.20',
    });
    expect(body.scheduled).toEqual([
      { plan: 'BASIC', period: 'MONTHLY', price: '105.02', validFrom: '2027-01-01' },
      { plan: 'BASIC', period: 'ANNUAL', price: '1050.20', validFrom: '2027-01-01' },
    ]);
    const later = await (await get(env(), new Date('2027-01-01T15:00:00Z'))).json();
    expect(later.plans[0].monthlyPrice).toBe('105.02');
    expect(later.scheduled).toEqual([]);
  });

  it('B36: answers the signed founders offer with its real counter; none when sold out', async () => {
    expect((await (await get(env())).json()).offer).toBeNull();
    const payload = parseCatalog(TOKEN)?.payload;
    if (!payload) throw new Error('sample must parse');
    const offer = {
      code: 'FOUNDERS' as const,
      label: 'Academias Fundadoras',
      slots: 10,
      taken: 4,
      months: 12,
      prices: (['BASIC', 'STANDARD', 'MULTISITE'] as const).flatMap((plan) => [
        { plan, period: 'MONTHLY' as const, amountCents: 6_900 },
        { plan, period: 'ANNUAL' as const, amountCents: 69_000 },
      ]),
    };
    const totals = { ...payload, pricesIncludeIgv: true, offer };
    expect(catalogAnswer(totals, TOKEN, '2026-12-15').offer).toMatchObject({
      taken: 4,
      remaining: 6,
      prices: [{ plan: 'BASIC', monthlyPrice: '69.00', annualPrice: '690.00' }, {}, {}],
    });
    expect(
      catalogAnswer({ ...totals, offer: { ...offer, taken: 10 } }, TOKEN, '2026-12-15').offer,
    ).toBeNull();
  });

  it('404 when nothing was published (the site keeps its built-in prices)', async () => {
    const res = await get(env({ CATALOG_KV: kv(null) }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ ok: false, message: 'Sin catálogo publicado.' });
  });

  it('503 without configuration or with a catalog not signed by Gafda', async () => {
    expect((await get(env({ CATALOG_KV: undefined }))).status).toBe(503);
    expect((await get(env({ LICENSE_PUBLIC_KEY: 'short' }))).status).toBe(503);
    expect((await get(env({ LICENSE_PUBLIC_KEY: 'A'.repeat(43) }))).status).toBe(503);
    const [prefix, , sig] = TOKEN.split('.');
    const forged = `${prefix}.${btoa('{}').replaceAll('=', '')}AAAAAAAAAAAAAAAAAAAAAAAA.${sig}`;
    const res = await get(env({ CATALOG_KV: kv(forged) }));
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await get(env({ CATALOG_KV_KEY: '../secret' }))).status).toBe(503);
  });

  it('only GET and HEAD', async () => {
    const res = await get(env(), undefined, 'POST');
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('GET, HEAD');
  });
});
