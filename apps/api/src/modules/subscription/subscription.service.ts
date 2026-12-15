import { type Prisma, requireAcademyId } from '@alq/database';
import {
  addDaysIso,
  type ComputedState,
  computeSubscriptionState,
  daysBetween,
  isAtLimit,
  isNearLimit,
  type LicensePeriod,
  limaToday,
  type SubscriptionPlan,
  type SubscriptionStatusDto,
  studentLimitOf,
} from '@alq/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Clock } from '../../infra/clock/clock.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { academyKey } from '../../infra/redis/academy-key.js';
import { RedisService } from '../../infra/redis/redis.service.js';
import { ThrottledWarn } from '../../infra/redis/throttled-warn.js';
import { LegalDocumentsService, type LegalPending } from './legal-documents.service.js';
import { PlanCatalogService } from './plan-catalog.service.js';
import { readPoolPlan } from './pool-plan.js';

/** Cached 60 s per academy (B17, B40): plan, trial start and legal status; cleared by every change. */
export const STATE_CACHE_KEY = 'sub:state';
const STATE_CACHE_SECONDS = 60;

/** The paid plan in force: an ALQL1 license (dedicated) or the row of `academies` (pool, B40). */
export interface PlanInForce {
  /** Identifies this paid period (dedupe key of the plan notices). */
  licenseId: string;
  plan: SubscriptionPlan;
  studentLimit: number | null;
  paidUntil: string;
  graceDays: number;
}

export interface CurrentLicense extends PlanInForce {
  id: string;
  period: LicensePeriod;
  startsAt: string;
  issuedAt: string;
}

export interface SubscriptionSnapshot {
  trialStartedOn: string;
  license: PlanInForce | null;
  legal: LegalPending;
  /** B40, pool: Lima date the Panel suspended the academy (null = not suspended). */
  suspendedOn: string | null;
}

const LICENSE_SELECT = {
  id: true,
  licenseId: true,
  plan: true,
  studentLimit: true,
  period: true,
  startsAt: true,
  paidUntil: true,
  graceDays: true,
  issuedAt: true,
} as const;

type Db = Prisma.TransactionClient;
const day = (d: Date) => d.toISOString().slice(0, 10);

/** The license in force = the newest `issued_at` (anti-rollback keeps it monotonic). */
export async function currentLicense(db: Db): Promise<CurrentLicense | null> {
  const row = await db.subscriptionLicense.findFirst({
    orderBy: [{ issuedAt: 'desc' }, { activatedAt: 'desc' }],
    select: LICENSE_SELECT,
  });
  if (!row) return null;
  return {
    ...row,
    startsAt: day(row.startsAt),
    paidUntil: day(row.paidUntil),
    issuedAt: row.issuedAt.toISOString(),
  };
}

/** Students that count for the plan: not deleted, not withdrawn (decision 35). */
export async function countPlanStudents(db: Db): Promise<number> {
  return db.student.count({ where: { deletedAt: null, status: { in: ['ACTIVE', 'SUSPENDED'] } } });
}

/**
 * State of the subscription (B17): TRIAL / ACTIVE / GRACE / SUSPENDED computed on every
 * request from the Lima business date; the inputs are cached in Redis with a Postgres fallback.
 */
@Injectable()
export class SubscriptionService {
  private readonly logger = new Logger(SubscriptionService.name);
  /** B20: Redis errors of the `sub:state` cache, at most one warning a minute per operation. */
  private readonly cacheWarn = new ThrottledWarn(this.logger, `cache ${STATE_CACHE_KEY}`);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly clock: Clock,
    private readonly legal: LegalDocumentsService,
    private readonly catalog: PlanCatalogService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  today(): string {
    return limaToday(this.clock.now());
  }

  async snapshot(): Promise<SubscriptionSnapshot> {
    try {
      const cached = await this.redis.client.get(academyKey(STATE_CACHE_KEY));
      if (cached) return JSON.parse(cached) as SubscriptionSnapshot;
    } catch (error) {
      // Redis is only a cache (an unreadable value counts too): fall back to Postgres.
      this.cacheWarn.warn('read', error, 'reading Postgres');
    }
    const snap = await this.load();
    try {
      const key = academyKey(STATE_CACHE_KEY);
      await this.redis.client.set(key, JSON.stringify(snap), 'EX', STATE_CACHE_SECONDS);
    } catch (error) {
      this.cacheWarn.warn('write', error, 'the next request reads Postgres again');
    }
    return snap;
  }

  /** After a license, profile or acceptance change (and in tests). */
  async invalidate(): Promise<void> {
    try {
      await this.redis.client.del(academyKey(STATE_CACHE_KEY));
    } catch (error) {
      this.cacheWarn.warn('clear', error, 'the old state may be served up to 60 s');
    }
  }

  async load(db: Db = this.prisma.client): Promise<SubscriptionSnapshot> {
    if (this.config.TENANCY_MODE === 'pool') {
      const pool = await readPoolPlan(db, this.catalog.entries(), this.clock.now());
      const { payingSince, ...plan } = pool;
      return { ...plan, legal: await this.legal.pending(db, payingSince) };
    }
    const academyId = requireAcademyId();
    const [state, license, first] = await Promise.all([
      db.subscriptionState.findUnique({ where: { academyId }, select: { trialStartedAt: true } }),
      currentLicense(db),
      db.subscriptionLicense.findFirst({
        orderBy: { activatedAt: 'asc' },
        select: { activatedAt: true },
      }),
    ]);
    // The migration creates the row; if someone removed it the trial counts from today.
    const trialStartedOn = limaToday(state?.trialStartedAt ?? this.clock.now());
    const legal = await this.legal.pending(db, first?.activatedAt ?? null);
    return { trialStartedOn, license, legal, suspendedOn: null };
  }

  computed(snap: SubscriptionSnapshot): ComputedState {
    const state = computeSubscriptionState({
      today: this.today(),
      trialStartedOn: snap.trialStartedOn,
      license: snap.license,
      legalDeadline: snap.legal.pending ? snap.legal.deadline : null,
    });
    // B40: the Panel can suspend an academy of the pool before its dates do.
    if (!snap.suspendedOn || state.state === 'SUSPENDED') return state;
    return {
      state: 'SUSPENDED',
      reason: snap.license ? 'PAYMENT' : 'TRIAL_ENDED',
      accessUntil: addDaysIso(snap.suspendedOn, -1),
    };
  }

  /** What the guard needs (cached). */
  async stateNow(): Promise<ComputedState> {
    return this.computed(await this.snapshot());
  }

  /**
   * B24: students allowed while there is no license (Básico, decision 52). B30: the Básico limit
   * of the accepted signed catalog, also for trials in progress (decision 64). Only the e2e
   * doubles override it, because their shared database holds students of every suite.
   */
  trialStudentLimit(): number | null {
    return this.catalog.trialLimit();
  }

  /** B24: the license's limit (null = Ilimitado) or, without a license, the trial's. */
  limitFor(license: Pick<PlanInForce, 'studentLimit'> | null): number | null {
    return studentLimitOf(license, this.trialStudentLimit());
  }

  /** Paid plan in force, read inside the caller's transaction (never cached). */
  async licenseIn(db: Db): Promise<PlanInForce | null> {
    if (this.config.TENANCY_MODE === 'pool') {
      return (await readPoolPlan(db, this.catalog.entries(), this.clock.now())).license;
    }
    return currentLicense(db);
  }

  /** Limit in force (license or trial), read inside the caller's transaction (never cached). */
  async currentLimit(db: Db): Promise<number | null> {
    return this.limitFor(await this.licenseIn(db));
  }

  async status(): Promise<SubscriptionStatusDto> {
    const snap = await this.snapshot();
    const s = this.computed(snap);
    const used = await countPlanStudents(this.prisma.client);
    const limit = this.limitFor(snap.license);
    const until = snap.license?.paidUntil ?? s.accessUntil;
    return {
      state: s.state,
      reason: s.reason,
      plan: snap.license?.plan ?? null,
      paidUntil: snap.license?.paidUntil ?? null,
      accessUntil: s.accessUntil,
      daysLeft: daysBetween(this.today(), until),
      studentLimit: limit,
      studentsUsed: used,
      nearLimit: isNearLimit(used, limit),
      atLimit: isAtLimit(used, limit),
      legalPending: snap.legal.pending,
      legalDeadline: snap.legal.deadline,
    };
  }
}
