import { z } from 'zod';
import { PageQuerySchema } from './auth.js';
import { MoneySchema } from './money.js';
import type { StudentSiteRef } from './students.js';
import { cleanText } from './text.js';

/**
 * Mirrors the Prisma `BillingMode` enum (ARQUITECTURA §7.3). The academy uses ENROLLMENT_CYCLE:
 * monthly periods anchored to the enrollment day (B10). SESSION_PACKAGE stays in the schema but
 * has no automatic billing in v1.
 */
export const BILLING_MODES = ['CALENDAR_MONTH', 'ENROLLMENT_CYCLE', 'SESSION_PACKAGE'] as const;
export type BillingModeName = (typeof BILLING_MODES)[number];

export const MAX_CYCLE_DAYS = 366;
export const MAX_SESSIONS_PER_CYCLE = 100;

const DueDaySchema = z.int().min(1).max(28);
const CycleDaysSchema = z.int().min(1).max(MAX_CYCLE_DAYS);
const SessionsSchema = z.int().min(1).max(MAX_SESSIONS_PER_CYCLE);

export interface BillingRuleFields {
  billingMode: BillingModeName;
  dueDay: number | null;
  cycleDays: number | null;
  sessionsPerCycle: number | null;
}

/**
 * Coherence of the billing fields (same rules as the `fee_plans_billing_*` CHECKs):
 * CALENDAR_MONTH needs `dueDay`; ENROLLMENT_CYCLE is monthly (B10: same day of every month,
 * client rule) so neither has `cycleDays`; SESSION_PACKAGE needs `sessionsPerCycle` (its
 * `cycleDays`, optional, is the package expiry);
 * `dueDay` only exists for CALENDAR_MONTH. Returns the field errors (empty = valid).
 */
export function billingRuleErrors(v: BillingRuleFields): Array<{ path: string; message: string }> {
  const errors: Array<{ path: string; message: string }> = [];
  if (v.billingMode === 'CALENDAR_MONTH') {
    if (v.dueDay == null)
      errors.push({ path: 'dueDay', message: 'is required for CALENDAR_MONTH' });
    if (v.cycleDays != null) {
      errors.push({ path: 'cycleDays', message: 'must be empty for CALENDAR_MONTH' });
    }
  } else if (v.dueDay != null) {
    errors.push({ path: 'dueDay', message: 'is only used by CALENDAR_MONTH' });
  }
  if (v.billingMode === 'ENROLLMENT_CYCLE' && v.cycleDays != null) {
    errors.push({ path: 'cycleDays', message: 'must be empty for ENROLLMENT_CYCLE (monthly)' });
  }
  if (v.billingMode === 'SESSION_PACKAGE' && v.sessionsPerCycle == null) {
    errors.push({ path: 'sessionsPerCycle', message: 'is required for SESSION_PACKAGE' });
  }
  return errors;
}

/**
 * New fee plan of a site. `amount` is a money string ("120.00", PEN). ENROLLMENT_CYCLE plans
 * bill every month on the enrollment's day. `siteId` defaults to the active site (x-site-id).
 */
export const FeePlanCreateSchema = z
  .object({
    siteId: z.uuid().optional(),
    name: cleanText(2, 80),
    amount: MoneySchema,
    description: cleanText(1, 300).nullable().optional(),
    billingMode: z.enum(BILLING_MODES).default('ENROLLMENT_CYCLE'),
    dueDay: DueDaySchema.nullable().optional(),
    cycleDays: CycleDaysSchema.nullable().optional(),
    sessionsPerCycle: SessionsSchema.nullable().optional(),
  })
  .strict()
  .transform((v) => ({
    ...v,
    dueDay: v.dueDay ?? null,
    cycleDays: v.cycleDays ?? null,
    sessionsPerCycle: v.sessionsPerCycle ?? null,
  }))
  .superRefine((v, ctx) => {
    for (const e of billingRuleErrors(v)) {
      ctx.addIssue({ code: 'custom', path: [e.path], message: e.message });
    }
  });
export type FeePlanCreateInput = z.input<typeof FeePlanCreateSchema>;
export type FeePlanCreateData = z.output<typeof FeePlanCreateSchema>;

/**
 * Partial update; `null` clears an optional field. The API merges it with the stored plan and
 * re-checks {@link billingRuleErrors}. `isActive: false` archives the plan (no new enrollments).
 */
export const FeePlanUpdateSchema = z
  .object({
    name: cleanText(2, 80),
    amount: MoneySchema,
    description: cleanText(1, 300).nullable(),
    billingMode: z.enum(BILLING_MODES),
    dueDay: DueDaySchema.nullable(),
    cycleDays: CycleDaysSchema.nullable(),
    sessionsPerCycle: SessionsSchema.nullable(),
    isActive: z.boolean(),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing to update' });
export type FeePlanUpdateInput = z.input<typeof FeePlanUpdateSchema>;
export type FeePlanUpdateData = z.output<typeof FeePlanUpdateSchema>;

export const FeePlanListQuerySchema = PageQuerySchema.extend({
  q: z.string().trim().min(1).max(80).optional(),
  /** `active` (default), `inactive` (archived) or `all`. */
  state: z.enum(['active', 'inactive', 'all']).default('active'),
});
export type FeePlanListQuery = z.output<typeof FeePlanListQuerySchema>;

export interface FeePlanRef {
  id: string;
  name: string;
  amount: string;
  currency: string;
  billingMode: BillingModeName;
}

export interface FeePlanDto extends FeePlanRef {
  site: StudentSiteRef;
  description: string | null;
  dueDay: number | null;
  cycleDays: number | null;
  sessionsPerCycle: number | null;
  isActive: boolean;
  /** ACTIVE + PAUSED enrollments using this plan. */
  openEnrollments: number;
  createdAt: string;
  updatedAt: string;
}
