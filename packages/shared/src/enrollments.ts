import { z } from 'zod';
import { PageQuerySchema } from './auth.js';
import { IsoDateSchema } from './dates.js';
import type { FeePlanRef } from './fee-plans.js';
import type { GroupScheduleDto, GroupStatusName } from './groups.js';
import { MoneySchema, moneyToCents } from './money.js';
import type { StudentSiteRef } from './students.js';
import { cleanText } from './text.js';

/** Mirrors the Prisma `EnrollmentStatus` enum. ENDED is terminal. */
export const ENROLLMENT_STATUSES = ['ACTIVE', 'PAUSED', 'ENDED'] as const;
export type EnrollmentStatusName = (typeof ENROLLMENT_STATUSES)[number];

/** "Open" enrollments hold a place in the group and block deleting/moving the student. */
export const OPEN_ENROLLMENT_STATUSES = ['ACTIVE', 'PAUSED'] as const;

/** How far ahead an enrollment may start. */
export const MAX_START_DAYS_AHEAD = 60;

const DateSchema = IsoDateSchema.refine((d) => d >= '2000-01-01', {
  message: 'is too far in the past',
});

const DISCOUNT_REASON = {
  message: 'is required when there is a discount',
  path: ['discountReason'],
};
/** Discount percentage (20 = 20 %, 50 = media beca). Mutually exclusive with `discountAmount`. */
export const DiscountPercentSchema = z.int().min(0).max(100);

const hasDiscount = (v: { discountAmount?: string; discountPercent?: number }) =>
  (v.discountAmount !== undefined && moneyToCents(v.discountAmount) > 0) ||
  (v.discountPercent ?? 0) > 0;
const hasReasonForDiscount = (v: {
  discountAmount?: string;
  discountPercent?: number;
  discountReason?: string | null;
}) => !hasDiscount(v) || !!v.discountReason;
const ONE_DISCOUNT = {
  message: 'use either discountAmount or discountPercent, not both',
  path: ['discountPercent'],
};
const oneDiscount = (v: { discountAmount?: string; discountPercent?: number }) =>
  !(
    v.discountAmount !== undefined &&
    moneyToCents(v.discountAmount) > 0 &&
    (v.discountPercent ?? 0) > 0
  );

/**
 * Enrolls a student in a group of the same site. `startDate` defaults to today (Lima).
 * A discount needs a fee plan and a reason; the API checks it is not above the plan amount.
 * `allowOutOfCategory` enrolls a student whose birth year is outside the group's range
 * (audited).
 */
export const EnrollmentCreateSchema = z
  .object({
    studentId: z.uuid(),
    groupId: z.uuid(),
    feePlanId: z.uuid().nullable().optional(),
    discountAmount: MoneySchema.default('0.00'),
    discountPercent: DiscountPercentSchema.default(0),
    discountReason: cleanText(3, 200).nullable().optional(),
    startDate: DateSchema.optional(),
    /**
     * First day of the first monthly period (B10). Defaults to `startDate`. A student who
     * already paid outside the system (migration from the Excel sheet) starts on the day the
     * next payment is due; the anchor day of the month is kept for every period.
     */
    billingAnchorDate: DateSchema.optional(),
    allowOutOfCategory: z.boolean().default(false),
  })
  .strict()
  .refine(hasReasonForDiscount, DISCOUNT_REASON)
  .refine(oneDiscount, ONE_DISCOUNT)
  .refine((v) => !hasDiscount(v) || !!v.feePlanId, {
    message: 'a discount needs a fee plan',
    path: ['discountAmount'],
  });
export type EnrollmentCreateInput = z.input<typeof EnrollmentCreateSchema>;
export type EnrollmentCreateData = z.output<typeof EnrollmentCreateSchema>;

/**
 * Plan/discount change or pause/resume (ACTIVE ↔ PAUSED). Ending uses `POST …/end`; changing
 * the group = end this enrollment and create a new one.
 */
export const EnrollmentUpdateSchema = z
  .object({
    feePlanId: z.uuid().nullable(),
    discountAmount: MoneySchema,
    discountPercent: DiscountPercentSchema,
    discountReason: cleanText(3, 200).nullable(),
    status: z.enum(OPEN_ENROLLMENT_STATUSES),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing to update' })
  .refine(oneDiscount, ONE_DISCOUNT);
export type EnrollmentUpdateInput = z.input<typeof EnrollmentUpdateSchema>;
export type EnrollmentUpdateData = z.output<typeof EnrollmentUpdateSchema>;

/** Ends an open enrollment. `endDate` defaults to today (or the start date if still ahead). */
export const EnrollmentEndSchema = z
  .object({ endDate: DateSchema.optional(), reason: cleanText(3, 200).optional() })
  .strict();
export type EnrollmentEndInput = z.input<typeof EnrollmentEndSchema>;
export type EnrollmentEndData = z.output<typeof EnrollmentEndSchema>;

export const EnrollmentListQuerySchema = PageQuerySchema.extend({
  studentId: z.uuid().optional(),
  groupId: z.uuid().optional(),
  /** `OPEN` (default) = ACTIVE + PAUSED; `ALL` includes ENDED. */
  status: z.enum([...ENROLLMENT_STATUSES, 'OPEN', 'ALL']).default('OPEN'),
});
export type EnrollmentListQuery = z.output<typeof EnrollmentListQuerySchema>;

export interface EnrollmentDto {
  id: string;
  site: StudentSiteRef;
  student: { id: string; firstName: string; lastName: string; birthDate: string };
  group: { id: string; name: string; category: string | null; status: GroupStatusName };
  feePlan: FeePlanRef | null;
  discountAmount: string;
  /** 0–100 (20 = 20 %). At most one of discountAmount / discountPercent is non-zero. */
  discountPercent: number;
  discountReason: string | null;
  startDate: string;
  endDate: string | null;
  status: EnrollmentStatusName;
  /** B10: first day of the monthly periods (the day of the month is the payment day). */
  billingAnchorDate: string;
  /** Start of the next period not issued yet (null: no plan or no automatic billing). */
  nextPeriodStart: string | null;
  /** Student's birth year is outside the group's range (enrolled with allowOutOfCategory). */
  outOfCategory: boolean;
  /** B13: leave (descanso) in force today or still ahead; null = none. */
  leave: { id: string; startDate: string; endDate: string } | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Weekly schedule of a student = their open enrollments. Fee data (`feePlan`,
 * `discountAmount`) is filled for staff and guardians, null for the student role.
 */
export interface StudentScheduleItemDto {
  enrollmentId: string;
  status: EnrollmentStatusName;
  startDate: string;
  group: { id: string; name: string; category: string | null; coachName: string | null };
  schedules: GroupScheduleDto[];
  feePlan: FeePlanRef | null;
  discountAmount: string | null;
  discountPercent: number | null;
  /** B13: leave (descanso) in force today or still ahead; null = none. */
  leave: { id: string; startDate: string; endDate: string } | null;
}

export interface StudentScheduleDto {
  studentId: string;
  items: StudentScheduleItemDto[];
}
