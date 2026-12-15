import { setTestFallbackAcademy } from '@alq/database';
import { TRIAL_STUDENT_LIMIT } from '@alq/shared';
import { Logger } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Clock } from '../../infra/clock/clock.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import type { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { RedisService } from '../../infra/redis/redis.service.js';
import type { LegalDocumentsService } from './legal-documents.service.js';
import type { PlanCatalogService } from './plan-catalog.service.js';
import {
  STATE_CACHE_KEY,
  SubscriptionService,
  type SubscriptionSnapshot,
} from './subscription.service.js';

const SNAP: SubscriptionSnapshot = {
  trialStartedOn: '2026-11-01',
  license: null,
  legal: { pending: false, deadline: null },
  suspendedOn: null,
};
const down = () => Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });

function service(redis: { get?: unknown; set?: unknown; del?: unknown }) {
  const s = new SubscriptionService(
    {} as PrismaService,
    { client: redis } as unknown as RedisService,
    { now: () => new Date('2026-11-23T15:00:00Z') } as Clock,
    {} as LegalDocumentsService,
    { trialLimit: () => TRIAL_STUDENT_LIMIT } as unknown as PlanCatalogService,
    { TENANCY_MODE: 'dedicated' } as AppConfig,
  );
  const load = vi.spyOn(s, 'load').mockResolvedValue(SNAP);
  return { s, load };
}

const ACADEMY = '0193b2c4-0000-7000-8000-00000000000a';
beforeAll(() => setTestFallbackAcademy(ACADEMY));
afterAll(() => setTestFallbackAcademy(null));
afterEach(() => vi.restoreAllMocks());

/** B20 · audit B17-A MEDIO-02: `sub:state` cache errors are logged (throttled), never thrown. */
describe('SubscriptionService · sub:state cache', () => {
  it('serves the cached snapshot without reading Postgres', async () => {
    const { s, load } = service({ get: vi.fn().mockResolvedValue(JSON.stringify(SNAP)) });
    expect(await s.snapshot()).toEqual(SNAP);
    expect(load).not.toHaveBeenCalled();
  });

  it('Redis down: falls back to Postgres and warns once per operation a minute', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { s, load } = service({
      get: vi.fn().mockRejectedValue(down()),
      set: vi.fn().mockRejectedValue(down()),
      del: vi.fn().mockRejectedValue(down()),
    });
    for (let i = 0; i < 5; i++) expect(await s.snapshot()).toEqual(SNAP);
    await s.invalidate();
    await s.invalidate();
    expect(load).toHaveBeenCalledTimes(5);
    const lines = warn.mock.calls.map((c) => String(c[0]));
    expect(lines).toEqual([
      `cache ${STATE_CACHE_KEY} read failed (Error:ECONNREFUSED): reading Postgres`,
      `cache ${STATE_CACHE_KEY} write failed (Error:ECONNREFUSED): the next request reads Postgres again`,
      `cache ${STATE_CACHE_KEY} clear failed (Error:ECONNREFUSED): the old state may be served up to 60 s`,
    ]);
  });

  it('an unreadable cached value counts as a read error and is replaced', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const set = vi.fn().mockResolvedValue('OK');
    const { s } = service({ get: vi.fn().mockResolvedValue('{not json'), set });
    expect(await s.snapshot()).toEqual(SNAP);
    expect(String(warn.mock.calls[0]?.[0])).toMatch(/read failed \(SyntaxError:n\/a\)/);
    expect(set).toHaveBeenCalledWith(
      `a:${ACADEMY}:${STATE_CACHE_KEY}`,
      JSON.stringify(SNAP),
      'EX',
      60,
    );
  });
});
