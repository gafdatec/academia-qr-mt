import { PLAN_CATALOG } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { PlanCatalogService } from '../src/modules/subscription/plan-catalog.service.js';
import { createTestApp } from './support/create-test-app.js';
import { Fixtures, login } from './support/fixtures.js';
import { signTestCatalog, testCatalog } from './support/subscription.js';

const SECRET = 'cron-secret-b30-e2e-0123456789abcdefghijkl';
/** What the site's `GET /api/catalogo` answers; each test sets it. */
let answer: () => Promise<string> = async () => {
  throw new Error('offline');
};
const site = (token: string) => JSON.stringify({ ok: true, catalogVersion: 0, token });

/**
 * B30 · signed plan catalog (decision 64): the daily maintenance job downloads it, checks the
 * signature with LICENSE_PUBLIC_KEY, keeps only newer versions, and "Mi plan" and the trial limit
 * follow it. The state row is shared, so it is reset before and after.
 */
describe('B30 · plan catalog from the Panel Acadexy (e2e)', () => {
  let app: NestExpressApplication;
  let fx: Fixtures;
  let sys = '';
  const reset = () =>
    app.get(PrismaService).client.planCatalogState.update({
      where: { id: 1 },
      data: {
        catalogVersion: null,
        token: null,
        acceptedAt: null,
        checkedAt: null,
        lastResult: null,
      },
    });
  const maintenance = async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/cron/maintenance')
      .set('Authorization', `Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    return res.body.catalog as { result: string; catalogVersion: number | null };
  };
  const detail = async () =>
    (await request(app.getHttpServer()).get('/api/v1/subscription').set('Cookie', sys)).body;

  beforeAll(async () => {
    app = await createTestApp({ CRON_SECRET: SECRET }, [], { catalogFetcher: () => answer() });
    await reset();
    await app.get(PlanCatalogService).load();
    fx = new Fixtures(app);
    sys = (await login(app, (await fx.user('sys', 'SYSTEM_ADMIN')).username)).cookie;
  });
  afterAll(async () => {
    await reset();
    await fx.cleanup();
    await app.close();
  });

  it('without a catalog, "Mi plan" shows the built-in one and the trial keeps 80', async () => {
    const d = await detail();
    expect(d.catalog).toEqual(PLAN_CATALOG);
    expect(d).toMatchObject({ scheduledPrices: [], catalogVersion: null });
    expect(app.get(PlanCatalogService).trialLimit()).toBe(80);
    expect(await maintenance()).toEqual({ result: 'UNAVAILABLE', catalogVersion: null });
  });

  it('accepts a signed catalog: prices, limits, scheduled change and trial limit follow it', async () => {
    answer = async () => site(signTestCatalog(testCatalog(2, 100)));
    expect(await maintenance()).toEqual({ result: 'ACCEPTED', catalogVersion: 2 });
    const d = await detail();
    expect(d.catalogVersion).toBe(2);
    expect(d.catalog[0]).toEqual({
      plan: 'BASIC',
      name: 'Básico',
      studentLimit: 100,
      monthlyPrice: '79.00',
      annualPrice: '790.00',
    });
    expect(d.scheduledPrices).toEqual([
      { plan: 'BASIC', period: 'MONTHLY', price: '89.00', validFrom: '2099-01-01' },
    ]);
    expect(app.get(PlanCatalogService).trialLimit()).toBe(100);
    const row = await app
      .get(PrismaService)
      .client.planCatalogState.findUniqueOrThrow({ where: { id: 1 } });
    expect(row).toMatchObject({ catalogVersion: 2, lastResult: 'ACCEPTED' });
  });

  it('never goes back, and never accepts a forged, foreign or broken answer', async () => {
    expect(await maintenance()).toEqual({ result: 'UNCHANGED', catalogVersion: 2 });
    answer = async () => site(signTestCatalog(testCatalog(1, 500)));
    expect(await maintenance()).toEqual({ result: 'OLDER', catalogVersion: 2 });
    const good = signTestCatalog(testCatalog(3, 500));
    const [prefix, body, sig] = good.split('.');
    const forged = signTestCatalog(testCatalog(3, 5000)).split('.')[1];
    answer = async () => site(`${prefix}.${forged}.${sig}`);
    expect((await maintenance()).result).toBe('INVALID');
    answer = async () => site(`${prefix}.${body}.${'A'.repeat(86)}`);
    expect((await maintenance()).result).toBe('INVALID');
    answer = async () => '<html>not json</html>';
    expect((await maintenance()).result).toBe('INVALID');
    answer = async () => {
      throw new Error('HTTP_503');
    };
    expect((await maintenance()).result).toBe('UNAVAILABLE');
    expect((await detail()).catalogVersion).toBe(2);
    expect(app.get(PlanCatalogService).trialLimit()).toBe(100);
  });

  it('a restarted API loads the accepted catalog from the database', async () => {
    const other = await createTestApp({ CRON_SECRET: SECRET });
    try {
      const service = other.get(PlanCatalogService);
      expect(service.version()).toBe(2);
      expect(service.trialLimit()).toBe(100);
    } finally {
      await other.close();
    }
  });

  it('without LICENSE_PUBLIC_KEY nothing is downloaded', async () => {
    const bare = await createTestApp({ CRON_SECRET: SECRET, LICENSE_PUBLIC_KEY: '' }, [], {
      catalogFetcher: async () => {
        throw new Error('must not be called');
      },
    });
    try {
      expect(await bare.get(PlanCatalogService).refresh()).toEqual({
        result: 'DISABLED',
        catalogVersion: 2,
      });
    } finally {
      await bare.close();
    }
  });
});
