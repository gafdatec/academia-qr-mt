import type { Prisma } from '@alq/database';
import { type EnrollmentDto, limaToday, periodOf } from '@alq/shared';
import { FEE_PLAN_REF_SELECT, toFeePlanRef } from '../fee-plans/fee-plans.mapper.js';
import type { Tx } from '../people/people.db.js';
import { fromDbDate } from '../people/people.mapper.js';

/** Live leaves (descanso, B13), most recent first: {@link currentLeave} picks the one in force. */
export const LIVE_LEAVES = {
  where: { cancelledAt: null },
  orderBy: { startDate: 'desc' },
  take: 12,
  select: { id: true, startDate: true, endDate: true },
} satisfies Prisma.Enrollment$leavesArgs;

/** The leave in force on `today` or the next one ahead (null = none). */
export function currentLeave(
  leaves: ReadonlyArray<{ id: string; startDate: Date; endDate: Date }>,
  today: string,
): { id: string; startDate: string; endDate: string } | null {
  const open = leaves
    .map((l) => ({ id: l.id, startDate: fromDbDate(l.startDate), endDate: fromDbDate(l.endDate) }))
    .filter((l) => l.endDate >= today)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  return open[0] ?? null;
}

export const ENROLLMENT_SELECT = {
  id: true,
  feePlanId: true,
  discountAmount: true,
  discountPercent: true,
  discountReason: true,
  startDate: true,
  endDate: true,
  status: true,
  billingAnchorDate: true,
  billingPeriodsIssued: true,
  createdAt: true,
  updatedAt: true,
  student: { select: { id: true, firstName: true, lastName: true, birthDate: true } },
  group: {
    select: {
      id: true,
      name: true,
      category: true,
      status: true,
      minBirthYear: true,
      maxBirthYear: true,
      site: { select: { id: true, code: true, name: true } },
    },
  },
  feePlan: { select: { ...FEE_PLAN_REF_SELECT, dueDay: true } },
  leaves: LIVE_LEAVES,
} satisfies Prisma.EnrollmentSelect;

export type EnrollmentRow = Prisma.EnrollmentGetPayload<{ select: typeof ENROLLMENT_SELECT }>;

/** Birth year outside the group's category range (only possible with allowOutOfCategory). */
export function isOutOfCategory(
  birthDate: Date,
  range: { minBirthYear: number | null; maxBirthYear: number | null },
): boolean {
  const year = birthDate.getUTCFullYear();
  return (
    (range.minBirthYear != null && year < range.minBirthYear) ||
    (range.maxBirthYear != null && year > range.maxBirthYear)
  );
}

export function toEnrollmentDto(row: EnrollmentRow): EnrollmentDto {
  const { site, minBirthYear, maxBirthYear, ...group } = row.group;
  return {
    id: row.id,
    site,
    student: { ...row.student, birthDate: fromDbDate(row.student.birthDate) },
    group,
    feePlan: row.feePlan ? toFeePlanRef(row.feePlan) : null,
    discountAmount: row.discountAmount.toFixed(2),
    discountPercent: row.discountPercent,
    discountReason: row.discountReason,
    startDate: fromDbDate(row.startDate),
    endDate: row.endDate ? fromDbDate(row.endDate) : null,
    status: row.status,
    billingAnchorDate: fromDbDate(row.billingAnchorDate),
    nextPeriodStart: nextPeriodStart(row),
    outOfCategory: isOutOfCategory(row.student.birthDate, { minBirthYear, maxBirthYear }),
    leave: currentLeave(row.leaves, limaToday()),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Audited fields (ids and amounts only: no personal data of the minor). */
export function enrollmentSnapshot(row: EnrollmentRow): Record<string, unknown> {
  return {
    studentId: row.student.id,
    groupId: row.group.id,
    feePlanId: row.feePlanId,
    discountAmount: row.discountAmount.toFixed(2),
    discountPercent: row.discountPercent,
    discountReason: row.discountReason,
    startDate: fromDbDate(row.startDate),
    endDate: row.endDate ? fromDbDate(row.endDate) : null,
    status: row.status,
    billingAnchorDate: fromDbDate(row.billingAnchorDate),
  };
}

/** Start of the next monthly period to issue (null: ended, no plan or no automatic billing). */
export function nextPeriodStart(row: {
  status: string;
  billingAnchorDate: Date;
  billingPeriodsIssued: number;
  feePlan: { billingMode: string; dueDay: number | null } | null;
}): string | null {
  if (row.status === 'ENDED' || !row.feePlan) return null;
  return (
    periodOf(row.feePlan, fromDbDate(row.billingAnchorDate), row.billingPeriodsIssued)?.start ??
    null
  );
}

export function readEnrollment(tx: Tx, id: string): Promise<EnrollmentRow> {
  return tx.enrollment.findUniqueOrThrow({ where: { id }, select: ENROLLMENT_SELECT });
}
