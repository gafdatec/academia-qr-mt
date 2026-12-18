import type { Prisma } from '@alq/database';
import { TRIAL_STUDENT_LIMIT } from '@alq/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppException } from '../../common/errors/app.exception.js';
import type { Clock } from '../../infra/clock/clock.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import type { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { RedisService } from '../../infra/redis/redis.service.js';
import type { LegalDocumentsService } from './legal-documents.service.js';
import type { PlanCatalogService } from './plan-catalog.service.js';
import { PlanLimitService } from './plan-limit.service.js';
import {
  type CurrentLicense,
  SubscriptionService,
  type SubscriptionSnapshot,
} from './subscription.service.js';
import { SubscriptionNotices } from './subscription-notices.js';

type Db = Prisma.TransactionClient;

const LICENSE: CurrentLicense = {
  id: 'l-1',
  licenseId: 'lic-1',
  plan: 'STANDARD',
  studentLimit: 250,
  period: 'MONTHLY',
  startsAt: '2026-11-01',
  paidUntil: '2026-12-15',
  graceDays: 7,
  issuedAt: '2026-11-01T00:00:00.000Z',
};

/** Fake database: one optional license row and a number of counted students. */
function fakeDb(license: CurrentLicense | null, students: number) {
  const row = license
    ? {
        ...license,
        startsAt: new Date(`${license.startsAt}T00:00:00Z`),
        paidUntil: new Date(`${license.paidUntil}T00:00:00Z`),
        issuedAt: new Date(license.issuedAt),
      }
    : null;
  const notifications: unknown[] = [];
  const db = {
    subscriptionLicense: { findFirst: vi.fn().mockResolvedValue(row) },
    student: { count: vi.fn().mockResolvedValue(students) },
    user: { findMany: vi.fn().mockResolvedValue([{ id: 'admin-1' }]) },
    notification: {
      createMany: vi.fn().mockImplementation(async ({ data }: { data: unknown[] }) => {
        notifications.push(...data);
        return { count: data.length };
      }),
    },
    $executeRaw: vi.fn().mockResolvedValue(1),
  };
  return { db, notifications, tx: db as unknown as Db };
}

function service(db: object, snap?: Partial<SubscriptionSnapshot>) {
  const s = new SubscriptionService(
    { client: db } as unknown as PrismaService,
    {} as RedisService,
    { now: () => new Date('2026-11-25T15:00:00Z') } as Clock,
    {} as LegalDocumentsService,
    { trialLimit: () => TRIAL_STUDENT_LIMIT } as unknown as PlanCatalogService,
    { TENANCY_MODE: 'dedicated' } as AppConfig,
  );
  const full: SubscriptionSnapshot = {
    trialStartedOn: '2026-11-24',
    license: null,
    legal: { pending: false, deadline: null },
    suspendedOn: null,
    ...snap,
  };
  vi.spyOn(s, 'snapshot').mockResolvedValue(full);
  vi.spyOn(s, 'load').mockResolvedValue(full);
  return s;
}

afterEach(() => vi.restoreAllMocks());

/** B24 · the free trial has the Básico limit (decision 52). */
describe('B24 · student limit of the free trial', () => {
  it('currentLimit: trial = 80, license = its limit, Ilimitado = none', async () => {
    const trial = fakeDb(null, 0);
    expect(await service(trial.db).currentLimit(trial.tx)).toBe(TRIAL_STUDENT_LIMIT);
    const std = fakeDb(LICENSE, 0);
    expect(await service(std.db).currentLimit(std.tx)).toBe(250);
    const unl = fakeDb({ ...LICENSE, plan: 'MULTISITE', studentLimit: null }, 0);
    expect(await service(unl.db).currentLimit(unl.tx)).toBeNull();
  });

  it('status in the trial reports the trial limit, the plan stays null', async () => {
    const { db } = fakeDb(null, 72);
    const st = await service(db).status();
    expect(st).toMatchObject({
      state: 'TRIAL',
      plan: null,
      paidUntil: null,
      studentLimit: TRIAL_STUDENT_LIMIT,
      studentsUsed: 72,
      nearLimit: true,
      atLimit: false,
    });
  });

  it('status with a license keeps the license limit', async () => {
    const { db } = fakeDb(LICENSE, 240);
    const st = await service(db, { license: LICENSE }).status();
    expect(st).toMatchObject({ plan: 'STANDARD', studentLimit: 250, nearLimit: true });
  });

  it('assertRoom: the 81st student of a trial is rejected with trial: true', async () => {
    const { db, tx } = fakeDb(null, TRIAL_STUDENT_LIMIT);
    const limit = new PlanLimitService(service(db));
    const err = await limit.assertRoom(tx, 1).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppException);
    expect((err as AppException).code).toBe('PLAN_STUDENT_LIMIT');
    expect((err as AppException).extensions).toEqual({
      limit: TRIAL_STUDENT_LIMIT,
      used: TRIAL_STUDENT_LIMIT,
      adding: 1,
      trial: true,
    });
    expect((err as AppException).detail).toMatch(/free trial allows 80/);
    expect(db.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('assertRoom: room left in the trial passes; a bulk load that does not fit is rejected', async () => {
    const { db, tx } = fakeDb(null, 78);
    const limit = new PlanLimitService(service(db));
    await expect(limit.assertRoom(tx, 2)).resolves.toBeUndefined();
    await expect(limit.assertRoom(tx, 3)).rejects.toMatchObject({
      code: 'PLAN_STUDENT_LIMIT',
      extensions: { limit: 80, used: 78, adding: 3, trial: true },
    });
    expect(await limit.slots(tx)).toEqual({ limit: 80, used: 78, free: 2 });
  });

  it('assertRoom: with a license the rejection says trial: false', async () => {
    const { db, tx } = fakeDb(LICENSE, 250);
    const limit = new PlanLimitService(service(db));
    await expect(limit.assertRoom(tx, 1)).rejects.toMatchObject({
      extensions: { limit: 250, used: 250, adding: 1, trial: false },
    });
  });
});

/** B42: the email quota only exists in a pool. */
const DEDICATED = { TENANCY_MODE: 'dedicated' } as AppConfig;

describe('B24 · 90 % / 100 % notices of the free trial', () => {
  const run = async (students: number, today = '2026-11-25', trialStartedOn = '2026-11-24') => {
    const { db, notifications } = fakeDb(null, students);
    const notices = new SubscriptionNotices(
      { client: db } as unknown as PrismaService,
      service(db, { trialStartedOn }),
      DEDICATED,
    );
    const count = await notices.run(today);
    return { count, notifications: notifications as { title: string; dedupeKey: string }[] };
  };

  it('below 90 % nothing is sent', async () => {
    expect((await run(71)).count).toBe(0);
  });

  it('at 90 % of the trial: one notice per trial, with the bigger plans', async () => {
    const { count, notifications } = await run(72);
    expect(count).toBe(1);
    expect(notifications[0]).toMatchObject({
      title: 'Usas el 90 % de la prueba gratis',
      dedupeKey: 'sub-limit-90:trial:admin-1',
    });
    expect(JSON.stringify(notifications[0])).toContain('Estándar o Ilimitado');
  });

  it('at 100 % of the trial', async () => {
    const { notifications } = await run(80);
    expect(notifications[0]).toMatchObject({
      title: 'Llegaste al límite de la prueba gratis',
      dedupeKey: 'sub-limit-100:trial:admin-1',
    });
  });

  it('a trial that already ended sends nothing (the staff are suspended)', async () => {
    expect((await run(80, '2026-12-10', '2026-11-24')).count).toBe(0);
  });

  it('with a license the plan notices are unchanged', async () => {
    const { db, notifications } = fakeDb(LICENSE, 250);
    const notices = new SubscriptionNotices(
      { client: db } as unknown as PrismaService,
      service(db, { license: LICENSE }),
      DEDICATED,
    );
    await notices.run('2026-11-25');
    expect(notifications.map((n) => (n as { dedupeKey: string }).dedupeKey)).toEqual([
      'sub-limit-100:lic-1:admin-1',
    ]);
  });
});
