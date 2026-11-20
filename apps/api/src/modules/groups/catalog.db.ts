import { OPEN_ENROLLMENT_STATUSES } from '@alq/shared';
import { HttpStatus } from '@nestjs/common';
import { type AccessContext, scopeWhere } from '../../common/auth/access-context.js';
import { AppException } from '../../common/errors/app.exception.js';
import type { Tx } from '../people/people.db.js';

/** ACTIVE + PAUSED: enrollments that hold a place in a group. */
export const OPEN_STATUSES = { in: [...OPEN_ENROLLMENT_STATUSES] };

export const groupNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Group not found.' });
export const feePlanNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Fee plan not found.' });

/** `time(0)` value for a wall-clock `HH:MM` (Lima). DB sessions run in UTC (B4 migration). */
export function toDbTime(time: string): Date {
  return new Date(`1970-01-01T${time}:00.000Z`);
}

export function fromDbTime(value: Date): string {
  return value.toISOString().slice(11, 16);
}

export interface LockedGroup {
  id: string;
  siteId: string;
  status: 'ACTIVE' | 'INACTIVE';
  capacity: number | null;
  minBirthYear: number | null;
  maxBirthYear: number | null;
  deletedAt: Date | null;
}

/**
 * Locks the group row (FOR UPDATE: serializes capacity, schedule and delete checks) and checks
 * it is in the caller's site scope and in the expected state; 404 otherwise.
 */
export async function lockGroup(
  tx: Tx,
  ctx: AccessContext,
  id: string,
  state: 'live' | 'deleted' = 'live',
): Promise<LockedGroup> {
  await tx.$queryRaw`SELECT id FROM groups WHERE id = ${id}::uuid FOR UPDATE`;
  const row = await tx.group.findFirst({
    // AND: the scope filter must never replace the id filter.
    where: {
      AND: [{ id }, scopeWhere(ctx)],
      deletedAt: state === 'live' ? null : { not: null },
    },
    select: {
      id: true,
      siteId: true,
      status: true,
      capacity: true,
      minBirthYear: true,
      maxBirthYear: true,
      deletedAt: true,
    },
  });
  if (!row) throw groupNotFound();
  return row;
}

export interface LockedFeePlan {
  id: string;
  siteId: string;
  isActive: boolean;
  amount: string;
  billingMode: 'CALENDAR_MONTH' | 'ENROLLMENT_CYCLE' | 'SESSION_PACKAGE';
  dueDay: number | null;
}

/**
 * Locks a fee plan of the caller's scope: `update` (FOR UPDATE) when changing the plan,
 * `share` (FOR SHARE) when an enrollment references it, so a concurrent change of billing
 * mode or amount waits for the enrollment to commit. 404 when missing or out of scope.
 */
export async function lockFeePlan(
  tx: Tx,
  ctx: AccessContext,
  id: string,
  mode: 'update' | 'share',
): Promise<LockedFeePlan> {
  if (mode === 'update') {
    await tx.$queryRaw`SELECT id FROM fee_plans WHERE id = ${id}::uuid FOR UPDATE`;
  } else {
    await tx.$queryRaw`SELECT id FROM fee_plans WHERE id = ${id}::uuid FOR SHARE`;
  }
  const row = await tx.feePlan.findFirst({
    where: { AND: [{ id }, scopeWhere(ctx)] },
    select: {
      id: true,
      siteId: true,
      isActive: true,
      amount: true,
      billingMode: true,
      dueDay: true,
    },
  });
  if (!row) throw feePlanNotFound();
  return { ...row, amount: row.amount.toFixed(2) };
}

/** Open enrollments of a group (or of a fee plan). */
export function countOpenEnrollments(
  tx: Tx,
  where: { groupId: string } | { feePlanId: string },
): Promise<number> {
  return tx.enrollment.count({ where: { ...where, status: OPEN_STATUSES } });
}
