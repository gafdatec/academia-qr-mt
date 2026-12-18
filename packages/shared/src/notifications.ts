import { z } from 'zod';
import { type Page, PageQuerySchema } from './auth.js';
import type { CatalogRefreshResult } from './catalog.js';
import { IsoDateSchema } from './dates.js';
import type { LicensePullResult } from './license-pull.js';
import { BooleanQuerySchema } from './text.js';

/**
 * In-app notifications and the email outbox (B11, ARQUITECTURA §7.4). Every user only reads and
 * marks their own notifications; staff may narrow them to one site with `x-site-id` (notices
 * without a site are always included).
 */

/** Mirrors the Prisma `NotificationType` enum. */
export const NOTIFICATION_TYPES = [
  'ATTENDANCE_RECORDED',
  'PAYMENT_DUE_SOON',
  'PAYMENT_OVERDUE',
  'PAYMENT_RECEIVED',
  'SYSTEM',
  'CLASS_CANCELLED',
] as const;
export type NotificationTypeName = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATIONS_MAX_PAGE_SIZE = 50;

export const NotificationListQuerySchema = PageQuerySchema.extend({
  pageSize: z.coerce.number().int().min(1).max(NOTIFICATIONS_MAX_PAGE_SIZE).default(20),
  unread: BooleanQuerySchema,
});
export type NotificationListQuery = z.output<typeof NotificationListQuerySchema>;

export interface NotificationDto {
  id: string;
  type: NotificationTypeName;
  title: string;
  body: string;
  siteId: string | null;
  /** Ids only (studentId, attendanceId, chargeId…), for deep links. */
  data: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPageDto extends Page<NotificationDto> {
  /** Unread in the same scope (bell badge). */
  unread: number;
}

export interface UnreadCountDto {
  unread: number;
}

/** Mirrors the Prisma `EmailTemplate` enum. */
export const EMAIL_TEMPLATES = [
  'ATTENDANCE_CONFIRMATION',
  'PAYMENT_REMINDER',
  'PAYMENT_OVERDUE',
  'PAYMENT_RECEIPT',
  'PASSWORD_RESET',
  'ACCOUNT_WELCOME',
  'CLASS_CANCELLED',
  'LEGAL_ACCEPTANCE',
  'LEGAL_PRIVACY_UPDATE',
  'RETENTION_NOTICE',
] as const;
export type EmailTemplateName = (typeof EMAIL_TEMPLATES)[number];

/**
 * Emails sent by default (B11, decision of 11-nov-2026: save sends). The others stay queued as
 * in-app only until EMAIL_ENABLED_TEMPLATES switches them on.
 */
export const DEFAULT_ENABLED_EMAIL_TEMPLATES: readonly EmailTemplateName[] = [
  'ATTENDANCE_CONFIRMATION',
  'PASSWORD_RESET',
  // B13: sent by hand only (debt reminder button), one per student and day
  'PAYMENT_OVERDUE',
  // B17: proof of the accepted legal documents (academy + copy to Gafda)
  'LEGAL_ACCEPTANCE',
  // B18: new version of the privacy policy, once per guardian and version (user 22-nov-2026)
  'LEGAL_PRIVACY_UPDATE',
  // B19: SYSTEM_ADMIN, students to be anonymized in 30 days (a few per month)
  'RETENTION_NOTICE',
];

/** Mirrors the Prisma `EmailStatus` enum. */
export const EMAIL_STATUSES = ['PENDING', 'PROCESSING', 'SENT', 'FAILED', 'CANCELLED'] as const;
export type EmailStatusName = (typeof EMAIL_STATUSES)[number];

export const EmailOutboxListQuerySchema = PageQuerySchema.extend({
  status: z.enum(EMAIL_STATUSES).optional(),
  template: z.enum(EMAIL_TEMPLATES).optional(),
  siteId: z.uuid().optional(),
  /** Created on/after this Lima date. */
  from: IsoDateSchema.optional(),
  /** Created on/before this Lima date. */
  to: IsoDateSchema.optional(),
});
export type EmailOutboxListQuery = z.output<typeof EmailOutboxListQuerySchema>;

/** Support view (SYSTEM_ADMIN): the address is masked, the payload is never returned. */
export interface EmailOutboxItemDto {
  id: string;
  template: EmailTemplateName;
  status: EmailStatusName;
  toEmail: string;
  subject: string;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  siteId: string | null;
  relatedEntity: string | null;
  relatedId: string | null;
  nextAttemptAt: string;
  sentAt: string | null;
  createdAt: string;
}

/** Sends counted by Lima day/month (informative: the plan of the mail provider). */
export interface EmailStatsDto {
  today: string;
  sentToday: number;
  sentThisMonth: number;
  /** B42: emails of the plan per month (pool); null = no quota (dedicated installation). */
  monthlyQuota: number | null;
  pending: number;
  failed: number;
  enabledTemplates: EmailTemplateName[];
  provider: string;
}

/**
 * B41 · `POST /cron/<job>` of a pool without `X-Academy`: the job ran for every academy that
 * still needed it. `academiesPending` > 0 (time budget) or `academiesFailed` > 0: call it again,
 * what is done is skipped (docker/ops/ops.sh does).
 */
export interface PoolRunResultDto {
  scope: 'pool';
  job: string;
  academiesDone: number;
  academiesFailed: number;
  academiesPending: number;
  /** Sum of every count of the academies' results. */
  totals: Record<string, number>;
}

export interface EmailDispatchResultDto {
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
  cancelled: number;
}

export interface RemindersRunResultDto {
  today: string;
  dueSoon: number;
  overdue: number;
  siteSummaries: number;
  /** B17: plan notices to the SYSTEM_ADMIN (expiry, grace, 90 % / 100 % of the limit). */
  subscriptionNotices: number;
  /** B18: emails queued to guardians for a new version of the privacy policy. */
  privacyNotices: number;
}

export interface MaintenanceRunResultDto {
  resetLinksCleared: number;
  sessionsDeleted: number;
  resetTokensDeleted: number;
  emailsDeleted: number;
  notificationsDeleted: number;
  /** B16: photos of deleted students removed from the bucket. */
  deletedStudentPhotosRemoved: number;
  /** B30: download of the signed plan catalog (ACAT1). */
  catalog: CatalogRefreshResult;
  /** B32: license sealed for this installation by the Panel Acadexy. */
  license: LicensePullResult;
}
