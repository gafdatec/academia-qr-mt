import { type Prisma, requireAcademyId } from '@alq/database';
import {
  addDaysIso,
  LICENSE_GRACE_DAYS_DEFAULT,
  limaToday,
  type PlanCatalogEntry,
  TRIAL_DAYS,
} from '@alq/shared';
import type { PlanInForce } from './subscription.service.js';

export interface PoolPlan {
  trialStartedOn: string;
  license: PlanInForce | null;
  suspendedOn: string | null;
  /** When the legal documents became mandatory (dedicated: the first license); null in trial. */
  payingSince: Date | null;
}

/**
 * B40 (ADR-0001) · in a pool the plan lives in `academies`, written by the Panel (the API has no
 * write grant on it): there are no licenses. A paid plan needs a status other than TRIAL, `plan`
 * and `paidUntil`; with any of them missing the academy stays on its trial clock, so an
 * incomplete row never gives free access. Same rules as a license from there on (7 days of grace).
 */
export async function readPoolPlan(
  db: Pick<Prisma.TransactionClient, 'academy'>,
  catalog: readonly PlanCatalogEntry[],
  now: Date,
): Promise<PoolPlan> {
  const a = await db.academy.findUniqueOrThrow({
    where: { id: requireAcademyId() },
    select: {
      status: true,
      plan: true,
      studentLimit: true,
      trialEndsAt: true,
      paidUntil: true,
      suspendedAt: true,
      createdAt: true,
    },
  });
  const trialStartedOn = a.trialEndsAt
    ? addDaysIso(limaToday(a.trialEndsAt), -TRIAL_DAYS)
    : limaToday(a.createdAt);
  let license: PlanInForce | null = null;
  if (a.status !== 'TRIAL' && a.plan && a.paidUntil) {
    const { plan } = a;
    const paidUntil = a.paidUntil.toISOString().slice(0, 10);
    license = {
      licenseId: `${plan}-${paidUntil}`,
      plan,
      studentLimit:
        a.studentLimit ?? catalog.find((entry) => entry.plan === plan)?.studentLimit ?? null,
      paidUntil,
      graceDays: LICENSE_GRACE_DAYS_DEFAULT,
    };
  }
  return {
    trialStartedOn,
    license,
    suspendedOn: a.status === 'SUSPENDED' ? limaToday(a.suspendedAt ?? now) : null,
    payingSince: license ? (a.trialEndsAt ?? a.createdAt) : null,
  };
}
