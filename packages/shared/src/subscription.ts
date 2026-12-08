import { z } from 'zod';
import type { ScheduledPriceDto } from './catalog.js';
import { addDaysIso } from './dates.js';
import { LICENSE_MAX_LENGTH, type LicensePeriod, type SubscriptionPlan } from './license.js';

/**
 * Plans and subscription (B17, decisions 33–36). The license is the source of truth for the
 * plan, the limit and the paid date; this catalog is for display only ("Mi plan").
 */
export interface PlanCatalogEntry {
  plan: SubscriptionPlan;
  name: string;
  /** Default student limit of the plan (null = no limit). */
  studentLimit: number | null;
  /** Monthly price in PEN, `numeric(10,2)` string, IGV INCLUDED since B36 (what the academy pays). */
  monthlyPrice: string;
  /** Annual price = 10 months (decision 34). */
  annualPrice: string;
}

export const ANNUAL_MONTHS_CHARGED = 10;
/**
 * B36 (decision 73, user 08-dic-2026; Panel Acadexy PB13, contract 1.5.0): the prices of the catalog
 * are what the academy pays, IGV INCLUDED: the REGULAR S/ 89 · 149 · 229 al mes (the "Academias
 * Fundadoras" price travels as the signed catalog `offer`). Gafda's receipt splits them
 * into value before IGV and IGV. Before B36 they were before IGV (the receipt added 18 %).
 */
export const PRICES_INCLUDE_IGV = true;
export const IGV_PERCENT = 18;

export const PLAN_CATALOG: readonly PlanCatalogEntry[] = [
  { plan: 'BASIC', name: 'Básico', studentLimit: 80, monthlyPrice: '89.00', annualPrice: '890.00' },
  {
    plan: 'STANDARD',
    name: 'Estándar',
    studentLimit: 250,
    monthlyPrice: '149.00',
    annualPrice: '1490.00',
  },
  {
    plan: 'MULTISITE',
    // B22 (decision 46): shown as "Ilimitado"; the code stays MULTISITE (licenses, database).
    name: 'Ilimitado',
    studentLimit: null,
    monthlyPrice: '229.00',
    annualPrice: '2290.00',
  },
];

export function planEntry(plan: SubscriptionPlan): PlanCatalogEntry {
  const entry = PLAN_CATALOG.find((p) => p.plan === plan);
  if (!entry) throw new Error(`unknown plan ${plan}`);
  return entry;
}

export const TRIAL_DAYS = 7;

/**
 * B24 (decision 52): the free trial always has the student limit of the Básico plan, whatever
 * plan the academy means to hire, so a trial never costs more to run than the cheapest plan.
 */
export const TRIAL_PLAN: SubscriptionPlan = 'BASIC';

function trialStudentLimit(): number {
  const limit = planEntry(TRIAL_PLAN).studentLimit;
  if (limit === null) throw new Error(`the trial plan ${TRIAL_PLAN} must have a student limit`);
  return limit;
}

/** Students allowed while there is no license (80 = Básico). */
export const TRIAL_STUDENT_LIMIT: number = trialStudentLimit();

/**
 * F29 (decision 53, user, 25-nov-2026): an unpaid trial is deleted 15 days after the staff are
 * suspended (day 22 of a 7-day trial), so it does not keep costing Railway. GafdaTec deletes
 * the installation by hand for now (Panel GafdaTec later); the app only shows the date.
 */
export const UNPAID_TRIAL_DELETE_DAYS = 15;

/**
 * B29 (decision 62, user, 27-nov-2026): on the suspension day Gafda powers off the web, the API,
 * the crons and Redis of an unpaid trial (`scripts/deploy/trial-power.mjs off`); only Postgres
 * stays on, so nobody (staff or families) can enter during the 15 days before the deletion.
 */
export function unpaidTrialPowerOffDate(accessUntil: string): string {
  return addDaysIso(accessUntil, 1);
}

/** Day an unpaid trial is deleted: `accessUntil` (last day of the trial) + 1 + 15. */
export function unpaidTrialDeletionDate(accessUntil: string): string {
  return addDaysIso(accessUntil, 1 + UNPAID_TRIAL_DELETE_DAYS);
}

/**
 * Student limit in force (B24): the license's (null = Ilimitado) or, without a license, the
 * trial's. The license is the only source of truth once there is one.
 */
export function studentLimitOf(
  license: { studentLimit: number | null } | null,
  trialLimit: number | null = TRIAL_STUDENT_LIMIT,
): number | null {
  return license ? license.studentLimit : trialLimit;
}
/** From this share of the limit the academy is told it may upgrade (decision 35). */
export const NEAR_LIMIT_PERCENT = 90;
/** Days a SYSTEM_ADMIN has to accept a new version of the legal documents (decision 37). */
export const LEGAL_ACCEPTANCE_DAYS = 14;

export const SUBSCRIPTION_STATES = ['TRIAL', 'ACTIVE', 'GRACE', 'SUSPENDED'] as const;
export type SubscriptionState = (typeof SUBSCRIPTION_STATES)[number];

/** Why the staff are blocked: unpaid, trial over without license, or legal documents pending. */
export const SUSPENSION_REASONS = ['PAYMENT', 'TRIAL_ENDED', 'LEGAL_ACCEPTANCE'] as const;
export type SuspensionReason = (typeof SUSPENSION_REASONS)[number];

export interface StateInput {
  /** Lima business date. */
  today: string;
  /** Lima date the trial started. */
  trialStartedOn: string;
  license: { paidUntil: string; graceDays: number } | null;
  /** Lima date until which the pending legal documents may still be accepted; null = none. */
  legalDeadline: string | null;
}

export interface ComputedState {
  state: SubscriptionState;
  reason: SuspensionReason | null;
  /** Last day of access before suspension (trial end, or paidUntil + grace). */
  accessUntil: string;
}

/** State machine of the B17 table (dates compared as Lima `YYYY-MM-DD` strings). */
export function computeSubscriptionState(input: StateInput): ComputedState {
  const { today, license } = input;
  if (!license) {
    const trialEnd = addDaysIso(input.trialStartedOn, TRIAL_DAYS);
    return today <= trialEnd
      ? { state: 'TRIAL', reason: null, accessUntil: trialEnd }
      : { state: 'SUSPENDED', reason: 'TRIAL_ENDED', accessUntil: trialEnd };
  }
  const graceEnd = addDaysIso(license.paidUntil, license.graceDays);
  if (today > graceEnd) return { state: 'SUSPENDED', reason: 'PAYMENT', accessUntil: graceEnd };
  if (input.legalDeadline !== null && today > input.legalDeadline) {
    return { state: 'SUSPENDED', reason: 'LEGAL_ACCEPTANCE', accessUntil: input.legalDeadline };
  }
  return {
    state: today <= license.paidUntil ? 'ACTIVE' : 'GRACE',
    reason: null,
    accessUntil: graceEnd,
  };
}

/** Whole days from `from` to `to` (Lima dates; negative when `to` is in the past). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function isNearLimit(used: number, limit: number | null): boolean {
  return limit !== null && used * 100 >= limit * NEAR_LIMIT_PERCENT;
}

export function isAtLimit(used: number, limit: number | null): boolean {
  return limit !== null && used >= limit;
}

/** `GET /subscription/status` (any staff). */
export interface SubscriptionStatusDto {
  state: SubscriptionState;
  reason: SuspensionReason | null;
  plan: SubscriptionPlan | null;
  /** null during the trial. */
  paidUntil: string | null;
  /** Last day of access before suspension. */
  accessUntil: string;
  /** Days left until `paidUntil` (trial: until its end); negative in GRACE. */
  daysLeft: number;
  /**
   * Limit in force: the license's (null = Ilimitado) or, without a license (`plan` null), the
   * trial's {@link TRIAL_STUDENT_LIMIT} (B24).
   */
  studentLimit: number | null;
  studentsUsed: number;
  nearLimit: boolean;
  atLimit: boolean;
  /** Legal documents waiting for the SYSTEM_ADMIN (new version or new profile data). */
  legalPending: boolean;
  legalDeadline: string | null;
}

export interface LicenseHistoryItemDto {
  id: string;
  licenseId: string;
  plan: SubscriptionPlan;
  studentLimit: number | null;
  period: LicensePeriod;
  startsAt: string;
  paidUntil: string;
  graceDays: number;
  issuedAt: string;
  activatedAt: string;
  /** null = activated at boot with LICENSE_TOKEN. */
  activatedBy: { id: string; firstName: string; lastName: string } | null;
}

export interface SalesContactDto {
  whatsapp: string | null;
  email: string | null;
  /** `https://wa.me/<number>?text=…` with the upgrade request prefilled (null without number). */
  whatsappUrl: string | null;
  mailtoUrl: string | null;
}

/** `GET /subscription` (SYSTEM_ADMIN; GENERAL_ADMIN read). The token is never returned. */
export interface SubscriptionDetailDto {
  status: SubscriptionStatusDto;
  instanceId: string;
  licenses: LicenseHistoryItemDto[];
  /** B30: the catalog in force today (signed ACAT1 accepted by this installation, or built-in). */
  catalog: readonly PlanCatalogEntry[];
  /** B30: published price changes that start later (shown as "Desde el …"). */
  scheduledPrices: ScheduledPriceDto[];
  /** B30: version of the accepted signed catalog; null = built-in catalog. */
  catalogVersion: number | null;
  /** false = show "+ IGV" next to the catalog prices. */
  pricesIncludeIgv: boolean;
  salesContact: SalesContactDto;
  /** Legal entity that provides the service (shown in "Mi plan"). */
  provider: { legalName: string; ruc: string };
}

/** Text of the "Mejorar plan" message (WhatsApp and email). */
export function upgradeMessage(academyName: string, instanceId: string): string {
  return `Hola, quiero mejorar el plan de ${academyName} (instalación ${instanceId}).`;
}

export function salesContact(
  whatsapp: string | null,
  email: string | null,
  academyName: string,
  instanceId: string,
): SalesContactDto {
  const text = encodeURIComponent(upgradeMessage(academyName, instanceId));
  return {
    whatsapp,
    email,
    whatsappUrl: whatsapp ? `https://wa.me/${whatsapp}?text=${text}` : null,
    mailtoUrl: email
      ? `mailto:${email}?subject=${encodeURIComponent('Mejorar plan')}&body=${text}`
      : null,
  };
}

/** One accepted document, as the screen showed it (decision 37). */
export const LegalAcceptanceInputSchema = z
  .object({
    documentId: z.enum(['terms', 'dpa', 'privacy']),
    version: z.string().regex(/^\d{1,3}\.\d{1,3}$/),
    contentHash: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict();
export type LegalAcceptanceInput = z.output<typeof LegalAcceptanceInputSchema>;

export const LegalAcceptancesSchema = z
  .array(LegalAcceptanceInputSchema)
  .max(3)
  .refine((list) => new Set(list.map((a) => a.documentId)).size === list.length, {
    message: 'each document only once',
  });

/** `POST /subscription/license`. */
export const LicenseActivateSchema = z
  .object({
    token: z.string().trim().min(10).max(LICENSE_MAX_LENGTH),
    acceptances: LegalAcceptancesSchema,
  })
  .strict();
export type LicenseActivateData = z.output<typeof LicenseActivateSchema>;

/** `POST /legal/acceptances` (new version of a document, or new profile data). */
export const LegalAcceptSchema = z.object({ acceptances: LegalAcceptancesSchema.min(1) }).strict();
export type LegalAcceptData = z.output<typeof LegalAcceptSchema>;

export interface LicenseActivationResultDto {
  /** false = the same license was already active (idempotent). */
  activated: boolean;
  status: SubscriptionStatusDto;
  acceptanceIds: string[];
}
