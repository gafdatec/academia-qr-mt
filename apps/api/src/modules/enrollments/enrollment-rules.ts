import { moneyToCents } from '@alq/shared';
import { HttpStatus } from '@nestjs/common';
import { type AccessContext, scopeWhere } from '../../common/auth/access-context.js';
import { AppException } from '../../common/errors/app.exception.js';
import { type LockedFeePlan, lockFeePlan } from '../groups/catalog.db.js';
import type { Tx } from '../people/people.db.js';
import { invalidField } from '../students/students.rules.js';

export const enrollmentNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Enrollment not found.' });

export function siteMismatch(what: 'group' | 'fee plan'): AppException {
  return new AppException(HttpStatus.CONFLICT, 'ENROLLMENT_SITE_MISMATCH', {
    detail: `The ${what} belongs to another site than the student.`,
  });
}

export function groupNotActive(): AppException {
  return new AppException(HttpStatus.CONFLICT, 'GROUP_NOT_ACTIVE', {
    detail: 'The group is not active.',
  });
}

export function studentNotActive(): AppException {
  return new AppException(HttpStatus.CONFLICT, 'STUDENT_NOT_ACTIVE', {
    detail: 'Only ACTIVE students can have active enrollments.',
  });
}

export function enrollmentEnded(): AppException {
  return new AppException(HttpStatus.CONFLICT, 'ENROLLMENT_ENDED', {
    detail: 'The enrollment is ended: create a new one.',
  });
}

export interface LockedEnrollment {
  id: string;
  studentId: string;
  groupId: string;
  siteId: string;
  feePlanId: string | null;
  discountAmount: string;
  discountPercent: number;
  discountReason: string | null;
  startDate: Date;
  status: 'ACTIVE' | 'PAUSED' | 'ENDED';
  billingAnchorDate: Date;
  billingPeriodsIssued: number;
}

/** Locks the enrollment (FOR UPDATE) if its group is in the caller's site scope; 404 otherwise. */
export async function lockEnrollment(
  tx: Tx,
  ctx: AccessContext,
  id: string,
): Promise<LockedEnrollment> {
  await tx.$queryRaw`SELECT id FROM enrollments WHERE id = ${id}::uuid FOR UPDATE`;
  const row = await tx.enrollment.findFirst({
    where: { AND: [{ id }, { group: scopeWhere(ctx) }] },
    select: {
      id: true,
      studentId: true,
      groupId: true,
      feePlanId: true,
      discountAmount: true,
      discountPercent: true,
      discountReason: true,
      startDate: true,
      status: true,
      billingAnchorDate: true,
      billingPeriodsIssued: true,
      group: { select: { siteId: true } },
    },
  });
  if (!row) throw enrollmentNotFound();
  const { group, discountAmount, ...rest } = row;
  return { ...rest, siteId: group.siteId, discountAmount: discountAmount.toFixed(2) };
}

/**
 * The fee plan an enrollment will use: same site, active when newly chosen (an archived plan
 * that is already set may stay), and not cheaper than the discount.
 */
export async function checkPlanAndDiscount(
  tx: Tx,
  ctx: AccessContext,
  opts: {
    siteId: string;
    feePlanId: string | null;
    newlyChosen: boolean;
    discountAmount: string;
    discountPercent: number;
    discountReason: string | null;
  },
): Promise<LockedFeePlan | null> {
  const discount = moneyToCents(opts.discountAmount);
  const hasDiscount = discount > 0 || opts.discountPercent > 0;
  if (discount > 0 && opts.discountPercent > 0) {
    throw invalidField('discountPercent', 'use either discountAmount or discountPercent, not both');
  }
  if (hasDiscount && !opts.feePlanId) {
    throw invalidField(
      discount > 0 ? 'discountAmount' : 'discountPercent',
      'a discount needs a fee plan',
    );
  }
  if (hasDiscount && !opts.discountReason) {
    throw invalidField('discountReason', 'is required when there is a discount');
  }
  if (!opts.feePlanId) return null;
  const plan = await lockFeePlan(tx, ctx, opts.feePlanId, 'share');
  if (plan.siteId !== opts.siteId) throw siteMismatch('fee plan');
  if (opts.newlyChosen && !plan.isActive) {
    throw new AppException(HttpStatus.CONFLICT, 'FEE_PLAN_NOT_ACTIVE', {
      detail: 'The fee plan is archived: choose an active plan.',
    });
  }
  if (discount > moneyToCents(plan.amount)) {
    throw invalidField('discountAmount', `must not exceed the plan amount (${plan.amount})`);
  }
  return plan;
}
