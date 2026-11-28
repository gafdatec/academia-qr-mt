import { PLAN_CATALOG } from '@alq/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BUILT_IN,
  loadLiveCatalog,
  longDate,
  readCatalogAnswer,
  resetLiveCatalog,
} from './live-catalog';
import { sitePlansOf, trialTextOf } from './plans';

const ANSWER = {
  ok: true,
  catalogVersion: 3,
  issuedAt: '2026-11-28T15:00:00.000Z',
  today: '2026-12-15',
  plans: [
    {
      plan: 'BASIC',
      name: 'Básico',
      studentLimit: 100,
      monthlyPrice: '79.00',
      annualPrice: '790.00',
    },
    {
      plan: 'STANDARD',
      name: 'Estándar',
      studentLimit: 250,
      monthlyPrice: '129.00',
      annualPrice: '1290.00',
    },
    {
      plan: 'MULTISITE',
      name: 'Ilimitado',
      studentLimit: null,
      monthlyPrice: '199.00',
      annualPrice: '1990.00',
    },
  ],
  scheduled: [{ plan: 'BASIC', period: 'MONTHLY', price: '89.00', validFrom: '2027-01-01' }],
  trialStudentLimit: 100,
  token: 'ACAT1.x.y',
};

afterEach(() => {
  resetLiveCatalog();
  vi.unstubAllGlobals();
});

describe('live catalog of the site (B30)', () => {
  it('reads a well-formed answer and refuses anything unexpected', () => {
    expect(readCatalogAnswer(ANSWER)).toEqual({
      plans: ANSWER.plans,
      scheduled: ANSWER.scheduled,
      trialStudentLimit: 100,
      catalogVersion: 3,
    });
    const bad = (over: object) => readCatalogAnswer({ ...ANSWER, ...over });
    expect(bad({ ok: false })).toBeNull();
    expect(bad({ plans: ANSWER.plans.slice(0, 2) })).toBeNull();
    expect(bad({ plans: [ANSWER.plans[1], ANSWER.plans[0], ANSWER.plans[2]] })).toBeNull();
    expect(
      bad({ plans: [{ ...ANSWER.plans[0], monthlyPrice: '79' }, ...ANSWER.plans.slice(1)] }),
    ).toBeNull();
    expect(
      bad({ plans: [{ ...ANSWER.plans[0], name: '<b>'.repeat(20) }, ...ANSWER.plans.slice(1)] }),
    ).toBeNull();
    expect(bad({ trialStudentLimit: 0 })).toBeNull();
    expect(bad({ scheduled: [{ ...ANSWER.scheduled[0], validFrom: 'mañana' }] })).toBeNull();
    expect(readCatalogAnswer(null)).toBeNull();
  });

  it('one request per page; 404, errors and bad JSON keep the built-in catalog', async () => {
    const f = vi.fn(async (_url: string) => new Response(JSON.stringify(ANSWER)));
    vi.stubGlobal('fetch', f);
    expect((await loadLiveCatalog()).catalogVersion).toBe(3);
    await loadLiveCatalog();
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0]?.[0]).toBe('/api/catalogo');
    for (const res of [
      async () => new Response('{"ok":false}', { status: 404 }),
      async () => new Response('<html>'),
      async () => Promise.reject(new TypeError('offline')),
    ]) {
      resetLiveCatalog();
      vi.stubGlobal('fetch', vi.fn(res));
      expect(await loadLiveCatalog()).toBe(BUILT_IN);
    }
  });

  it('builds the same cards and texts from any catalog', () => {
    const live = readCatalogAnswer(ANSWER);
    expect(sitePlansOf(live?.plans ?? [])[0]).toMatchObject({
      id: 'basic',
      students: 'Hasta 100 alumnos',
      monthly: '79',
    });
    expect(sitePlansOf(PLAN_CATALOG)[0]?.students).toBe('Hasta 80 alumnos');
    expect(trialTextOf(100)).toBe('7 días gratis con hasta 100 alumnos');
    expect(longDate('2027-01-01')).toBe('1 de enero de 2027');
  });
});
