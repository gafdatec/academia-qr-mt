import { z } from 'zod';

/** Email templates with a renderer (names = Prisma enum `EmailTemplate`). */
export const RENDERABLE_TEMPLATES = [
  'ATTENDANCE_CONFIRMATION',
  'PASSWORD_RESET',
  'PAYMENT_RECEIPT',
  'CLASS_CANCELLED',
  'PAYMENT_OVERDUE',
  'LEGAL_ACCEPTANCE',
  'LEGAL_PRIVACY_UPDATE',
  'RETENTION_NOTICE',
] as const;
export type RenderableTemplate = (typeof RENDERABLE_TEMPLATES)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const money = z.string().regex(/^\d+\.\d{2}$/);
const name = z.string().min(1).max(120);

/** Written by B8 `queueAttendanceNotices` (one email per student and day, B11). */
export const AttendancePayloadSchema = z.object({
  guardianFirstName: name,
  studentFirstName: name,
  studentLastName: name,
  siteName: name,
  groupName: name,
  sessionDate: isoDate,
  localTime: z.string().regex(/^\d{2}:\d{2}$/),
  status: z.enum(['PRESENT', 'LATE']),
  debt: z.object({
    hasOverdue: z.boolean(),
    overdueCharges: z.number().int().min(0),
    overdueAmount: money,
  }),
});

/** Written by B4 `PasswordService.forgot`. */
export const PasswordResetPayloadSchema = z.object({
  firstName: name,
  resetUrl: z.url(),
  expiresInMinutes: z.number().int().min(1).max(1440),
});

/** Written by B10 `queuePaymentNotice` (off by default, EMAIL_ENABLED_TEMPLATES). */
export const PaymentReceiptPayloadSchema = z.object({
  guardianFirstName: name,
  receiptNumber: z.string().min(1).max(40),
  studentFirstName: name,
  studentLastName: name,
  siteName: name,
  amount: money,
  method: z.string().min(1).max(30),
  paidOn: isoDate,
  allocations: z
    .array(z.object({ description: z.string().max(200), amount: money }))
    .max(50)
    .default([]),
});

/** Written by B10 class cancellations (off by default). */
export const ClassCancelledPayloadSchema = z.object({
  guardianFirstName: name,
  siteName: name,
  groupName: name,
  sessionDate: isoDate,
  reason: z.string().min(1).max(500),
  makeupUntil: isoDate,
});

/** Written by B13 debt reminders (sent by hand, one per student and day). */
export const PaymentOverduePayloadSchema = z.object({
  guardianFirstName: name,
  studentFirstName: name,
  studentLastName: name,
  siteName: name,
  sitePhone: z.string().max(20).nullable().default(null),
  totalOverdue: money,
  items: z
    .array(z.object({ description: z.string().max(200), dueDate: isoDate, amount: money }))
    .min(1)
    .max(30),
});

/** Written by B17 when the SYSTEM_ADMIN accepts the legal documents (academy + copy to Gafda). */
export const LegalAcceptancePayloadSchema = z.object({
  academyName: name,
  legalName: z.string().min(1).max(200),
  /** Type and masked number, e.g. "RUC ********086". */
  customerDocument: z.string().min(1).max(40),
  acceptedBy: z.string().min(1).max(170),
  acceptedAt: z.iso.datetime(),
  documents: z
    .array(
      z.object({
        title: z.string().min(1).max(120),
        version: z.string().min(1).max(10),
        sha256: z.string().regex(/^[0-9a-f]{64}$/),
        url: z.url(),
      }),
    )
    .min(1)
    .max(3),
});

/**
 * Written by B18 `LegalNotices` when a new version of the privacy policy is in force: one email
 * per guardian and version. `privacyUrl` must be on APP_URL (checked when rendering).
 */
export const LegalPrivacyUpdatePayloadSchema = z.object({
  guardianFirstName: name,
  academyName: name,
  version: z.string().regex(/^\d{1,3}\.\d{1,3}$/),
  effectiveFrom: isoDate,
  changes: z.array(z.string().min(1).max(300)).min(1).max(10),
  privacyUrl: z.url(),
});

/**
 * Written by B19 `RetentionNotices`: one email per SYSTEM_ADMIN when students reach the notice
 * window. Counts and dates only (never names of the students).
 */
export const RetentionNoticePayloadSchema = z.object({
  firstName: name,
  academyName: name,
  students: z.number().int().min(1).max(100_000),
  anonymizeOn: isoDate,
  studentYears: z.number().int().min(1).max(10),
  paymentYears: z.number().int().min(1).max(20),
});

export type RetentionNoticePayload = z.infer<typeof RetentionNoticePayloadSchema>;
export type LegalPrivacyUpdatePayload = z.infer<typeof LegalPrivacyUpdatePayloadSchema>;
export type LegalAcceptancePayload = z.infer<typeof LegalAcceptancePayloadSchema>;
export type PaymentOverduePayload = z.infer<typeof PaymentOverduePayloadSchema>;
export type AttendancePayload = z.infer<typeof AttendancePayloadSchema>;
export type PasswordResetPayload = z.infer<typeof PasswordResetPayloadSchema>;
export type PaymentReceiptPayload = z.infer<typeof PaymentReceiptPayloadSchema>;
export type ClassCancelledPayload = z.infer<typeof ClassCancelledPayloadSchema>;
