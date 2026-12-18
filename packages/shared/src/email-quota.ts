import type { SubscriptionPlan } from './license.js';

/**
 * B42 · emails per Lima month that an academy of a POOL may send (all of them share one Resend
 * account). About twice what a full plan needs with one attendance email per student and day
 * (decision 17). It is also written in the Terms (2.5, version 1.2): a change here changes that
 * text and every academy must accept it again. A dedicated installation has no quota.
 */
export const EMAIL_MONTHLY_QUOTA: Readonly<Record<SubscriptionPlan | 'TRIAL', number>> = {
  TRIAL: 1_000,
  BASIC: 3_000,
  STANDARD: 10_000,
  MULTISITE: 40_000,
};

/** Percent of the quota that warns the administrators. */
export const EMAIL_QUOTA_NOTICE_PERCENT = 80;

/** Access to the account and legal duties: sent even when the quota is used up. */
export const EMAIL_QUOTA_EXEMPT = [
  'PASSWORD_RESET',
  'ACCOUNT_WELCOME',
  'LEGAL_ACCEPTANCE',
  'LEGAL_PRIVACY_UPDATE',
  'RETENTION_NOTICE',
] as const;

/** `plan` null = no paid plan (trial). */
export const emailQuotaOf = (plan: SubscriptionPlan | null): number =>
  EMAIL_MONTHLY_QUOTA[plan ?? 'TRIAL'];
