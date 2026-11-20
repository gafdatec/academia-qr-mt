import type { Prisma } from '@alq/database';
import type { FeePlanDto, FeePlanRef } from '@alq/shared';
import { OPEN_STATUSES } from '../groups/catalog.db.js';
import type { Tx } from '../people/people.db.js';

export const FEE_PLAN_REF_SELECT = {
  id: true,
  name: true,
  amount: true,
  currency: true,
  billingMode: true,
} satisfies Prisma.FeePlanSelect;

type FeePlanRefRow = Prisma.FeePlanGetPayload<{ select: typeof FEE_PLAN_REF_SELECT }>;

export const FEE_PLAN_SELECT = {
  ...FEE_PLAN_REF_SELECT,
  site: { select: { id: true, code: true, name: true } },
  description: true,
  dueDay: true,
  cycleDays: true,
  sessionsPerCycle: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { enrollments: { where: { status: OPEN_STATUSES } } } },
} satisfies Prisma.FeePlanSelect;

export type FeePlanRow = Prisma.FeePlanGetPayload<{ select: typeof FEE_PLAN_SELECT }>;

/** Money leaves the API as a 2-decimal string (never a JS number). */
export function toFeePlanRef(row: FeePlanRefRow): FeePlanRef {
  return {
    id: row.id,
    name: row.name,
    amount: row.amount.toFixed(2),
    currency: row.currency,
    billingMode: row.billingMode,
  };
}

export function toFeePlanDto(row: FeePlanRow): FeePlanDto {
  return {
    ...toFeePlanRef(row),
    site: row.site,
    description: row.description,
    dueDay: row.dueDay,
    cycleDays: row.cycleDays,
    sessionsPerCycle: row.sessionsPerCycle,
    isActive: row.isActive,
    openEnrollments: row._count.enrollments,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function feePlanSnapshot(row: FeePlanRow): Record<string, unknown> {
  return {
    name: row.name,
    amount: row.amount.toFixed(2),
    description: row.description,
    billingMode: row.billingMode,
    dueDay: row.dueDay,
    cycleDays: row.cycleDays,
    sessionsPerCycle: row.sessionsPerCycle,
    isActive: row.isActive,
  };
}

export function readFeePlan(tx: Tx, id: string): Promise<FeePlanRow> {
  return tx.feePlan.findUniqueOrThrow({ where: { id }, select: FEE_PLAN_SELECT });
}
