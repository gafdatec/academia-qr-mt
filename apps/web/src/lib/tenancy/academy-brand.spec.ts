import { academyBrandOf, BRAND, PRODUCT_BRAND } from '@alq/shared';
import { describe, expect, it, vi } from 'vitest';
import { loadAcademyBrand, requestBrand } from './academy-brand';
import { sameBrand } from './brand-context';

const brand = academyBrandOf(
  {
    slug: 'andes',
    name: 'Academia Los Andes',
    shortName: null,
    initials: null,
    subtitle: null,
    primaryColor: '#c8102e',
    province: null,
    sport: null,
  },
  null,
);
const answer = (status: number, body: unknown = {}) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const down = vi.fn(async () => {
  throw new Error('down');
}) as unknown as typeof fetch;

describe('F40 · brand of the subdomain', () => {
  it('asks the API once a minute, with the academy in the header', async () => {
    const api = answer(200, brand);
    expect(await loadAcademyBrand('andes', 0, api)).toEqual(brand);
    expect(await loadAcademyBrand('andes', 59_000, api)).toEqual(brand);
    expect(api).toHaveBeenCalledTimes(1);
    const [url, init] = vi.mocked(api).mock.calls[0] ?? [];
    expect(String(url)).toMatch(/\/api\/v1\/academy\/brand$/);
    expect(init?.headers).toMatchObject({ 'x-academy': 'andes' });
    await loadAcademyBrand('andes', 61_000, api);
    expect(api).toHaveBeenCalledTimes(2);
  });

  it('API down: the last brand known, else undefined; never "not found"', async () => {
    expect(await loadAcademyBrand('andes', 10_000_000, down)).toEqual(brand);
    expect(await loadAcademyBrand('andes', 10_000_000, answer(503))).toEqual(brand);
    expect(await loadAcademyBrand('nueva', 0, down)).toBeUndefined();
    expect(await loadAcademyBrand('nueva', 0, answer(500))).toBeUndefined();
  });

  it('404 = no academy, only for some seconds', async () => {
    expect(await loadAcademyBrand('casi', 0, answer(404))).toBeNull();
    expect(await loadAcademyBrand('casi', 1_000, answer(200, brand))).toBeNull();
    expect(await loadAcademyBrand('casi', 6_000, answer(200, brand))).toEqual(brand);
  });

  it('an answer with something that is not a brand is not used', async () => {
    const bad = answer(200, { ...brand, primaryColor: 'red}</style>' });
    expect(await loadAcademyBrand('raro', 0, bad)).toBeUndefined();
  });

  it('dedicated: the brand of the build, without reading the request', async () => {
    expect(await requestBrand()).toEqual({ brand: BRAND, found: true });
  });

  it('sameBrand compares what is shown', () => {
    expect(sameBrand(brand, { ...brand })).toBe(true);
    expect(sameBrand(brand, { ...brand, primaryColor: '#000000' })).toBe(false);
    expect(sameBrand(brand, PRODUCT_BRAND)).toBe(false);
  });
});
