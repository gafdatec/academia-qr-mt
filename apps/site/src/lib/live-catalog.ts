'use client';

import {
  type CatalogOfferDto,
  PLAN_CATALOG,
  type PlanCatalogEntry,
  type ScheduledPriceDto,
  SUBSCRIPTION_PLANS,
  TRIAL_STUDENT_LIMIT,
} from '@alq/shared';
import { useEffect, useState } from 'react';

/**
 * B30 (decision 64) · prices published by Gafda (`GET /api/catalogo`, checked by the Pages
 * Function). The static page renders the built-in catalog first (also for search engines); after
 * loading, the cards, the trial limit and the signup form switch to the published values. Any
 * problem (404, network, unexpected shape) keeps the built-in ones.
 */
export interface LiveCatalog {
  plans: readonly PlanCatalogEntry[];
  scheduled: readonly ScheduledPriceDto[];
  trialStudentLimit: number;
  /** null = built-in catalog. */
  catalogVersion: number | null;
  /**
   * B36: the "Academias Fundadoras" offer signed by Gafda while slots are left; null when there is
   * none, it is sold out or the catalog is the built-in one (the counter is never invented).
   */
  offer: CatalogOfferDto | null;
}

export const BUILT_IN: LiveCatalog = {
  plans: PLAN_CATALOG,
  scheduled: [],
  trialStudentLimit: TRIAL_STUDENT_LIMIT,
  catalogVersion: null,
  offer: null,
};

/** Strict reading of the offer: anything unexpected means "no offer" (the plans still load). */
export function readOffer(value: unknown): CatalogOfferDto | null {
  if (!value || typeof value !== 'object') return null;
  const o = value as Record<string, unknown>;
  const int = (v: unknown, max: number) =>
    Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
  if (
    o.code !== 'FOUNDERS' ||
    typeof o.label !== 'string' ||
    o.label.length < 3 ||
    o.label.length > 60 ||
    !int(o.slots, 1000) ||
    !int(o.taken, 1000) ||
    !int(o.remaining, 1000) ||
    !int(o.months, 36) ||
    (o.slots as number) < 1 ||
    (o.taken as number) + (o.remaining as number) !== o.slots ||
    (o.remaining as number) < 1 ||
    !Array.isArray(o.prices) ||
    o.prices.length !== SUBSCRIPTION_PLANS.length
  ) {
    return null;
  }
  const prices = o.prices as Record<string, unknown>[];
  const ok = prices.every(
    (p, i) =>
      p.plan === SUBSCRIPTION_PLANS[i] &&
      typeof p.monthlyPrice === 'string' &&
      MONEY.test(p.monthlyPrice) &&
      typeof p.annualPrice === 'string' &&
      MONEY.test(p.annualPrice),
  );
  if (!ok) return null;
  return {
    code: 'FOUNDERS',
    label: o.label,
    slots: o.slots as number,
    taken: o.taken as number,
    remaining: o.remaining as number,
    months: o.months as number,
    prices: prices.map((p) => ({
      plan: p.plan as CatalogOfferDto['prices'][number]['plan'],
      monthlyPrice: p.monthlyPrice as string,
      annualPrice: p.annualPrice as string,
    })),
  };
}

const MONEY = /^\d{1,7}\.\d{2}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isLimit = (v: unknown) => v === null || (Number.isInteger(v) && (v as number) > 0);

/** Strict reading of the answer: anything unexpected means "keep the built-in catalog". */
export function readCatalogAnswer(json: unknown): LiveCatalog | null {
  if (!json || typeof json !== 'object') return null;
  const a = json as Record<string, unknown>;
  if (a.ok !== true || !Array.isArray(a.plans) || !Array.isArray(a.scheduled)) return null;
  const plans = a.plans as Record<string, unknown>[];
  const okPlans =
    plans.length === SUBSCRIPTION_PLANS.length &&
    plans.every(
      (p, i) =>
        p.plan === SUBSCRIPTION_PLANS[i] &&
        typeof p.name === 'string' &&
        p.name.length > 0 &&
        p.name.length <= 40 &&
        isLimit(p.studentLimit) &&
        typeof p.monthlyPrice === 'string' &&
        MONEY.test(p.monthlyPrice) &&
        typeof p.annualPrice === 'string' &&
        MONEY.test(p.annualPrice),
    );
  const scheduled = a.scheduled as Record<string, unknown>[];
  const okScheduled =
    scheduled.length <= 24 &&
    scheduled.every(
      (s) =>
        SUBSCRIPTION_PLANS.includes(s.plan as never) &&
        (s.period === 'MONTHLY' || s.period === 'ANNUAL') &&
        typeof s.price === 'string' &&
        MONEY.test(s.price) &&
        typeof s.validFrom === 'string' &&
        DAY.test(s.validFrom),
    );
  const limit = a.trialStudentLimit;
  if (!okPlans || !okScheduled || !Number.isInteger(limit) || (limit as number) < 1) return null;
  return {
    plans: plans.map((p) => ({
      plan: p.plan as PlanCatalogEntry['plan'],
      name: p.name as string,
      studentLimit: p.studentLimit as number | null,
      monthlyPrice: p.monthlyPrice as string,
      annualPrice: p.annualPrice as string,
    })),
    scheduled: scheduled.map((s) => ({
      plan: s.plan as ScheduledPriceDto['plan'],
      period: s.period as ScheduledPriceDto['period'],
      price: s.price as string,
      validFrom: s.validFrom as string,
    })),
    trialStudentLimit: limit as number,
    catalogVersion: Number.isInteger(a.catalogVersion) ? (a.catalogVersion as number) : null,
    offer: readOffer(a.offer),
  };
}

let request: Promise<LiveCatalog> | null = null;

/** One request per page load, shared by every component. */
export function loadLiveCatalog(): Promise<LiveCatalog> {
  request ??= fetch('/api/catalogo', { headers: { Accept: 'application/json' } })
    .then(async (res) => (res.ok ? (readCatalogAnswer(await res.json()) ?? BUILT_IN) : BUILT_IN))
    .catch(() => BUILT_IN);
  return request;
}

/** Test helper: forget the shared request. */
export function resetLiveCatalog(): void {
  request = null;
}

export function useLiveCatalog(): LiveCatalog {
  const [catalog, setCatalog] = useState<LiveCatalog>(BUILT_IN);
  useEffect(() => {
    let active = true;
    void loadLiveCatalog().then((c) => {
      if (active) setCatalog(c);
    });
    return () => {
      active = false;
    };
  }, []);
  return catalog;
}

const DATE = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

/** "2027-01-01" → "1 de enero de 2027" (a Lima business date, formatted as is). */
export function longDate(isoDate: string): string {
  return DATE.format(new Date(`${isoDate}T12:00:00Z`));
}
