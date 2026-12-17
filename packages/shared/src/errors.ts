import { z } from 'zod';

/**
 * Stable machine-readable error codes returned by the API in RFC 9457 problem details (`code`).
 * The web maps them to Spanish (Peru) messages. Never rename a code: add new ones instead.
 */
export const ERROR_CODES = [
  'BAD_REQUEST',
  'VALIDATION_FAILED',
  'MALFORMED_JSON',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'METHOD_NOT_ALLOWED',
  'CONFLICT',
  'UNIQUE_VIOLATION',
  'FOREIGN_KEY_VIOLATION',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'SERVICE_UNAVAILABLE',
  'DATABASE_UNAVAILABLE',
  // B4 · auth, RBAC, site scope, devices
  'INVALID_CREDENTIALS',
  'SESSION_INVALID',
  'PASSWORD_CHANGE_REQUIRED',
  'PASSWORD_REUSE',
  'INVALID_RESET_TOKEN',
  'READ_ONLY_ROLE',
  'SITE_REQUIRED',
  'SITE_FORBIDDEN',
  'ORIGIN_MISMATCH',
  'DEVICE_REVOKED',
  'DEVICE_CONFLICT',
  // B5 · sites and users
  'SITE_CODE_TAKEN',
  'SITE_HAS_ACTIVE_STUDENTS',
  'USER_ALREADY_EXISTS',
  'LAST_SYSTEM_ADMIN',
  'CANNOT_MODIFY_SELF',
  'USER_ROLE_NOT_MANAGED',
  'INVALID_SITE_ASSIGNMENT',
  // B6 · students, guardians, photos, consents, family accounts
  'STUDENT_ALREADY_EXISTS',
  'GUARDIAN_ALREADY_EXISTS',
  'GUARDIAN_NOT_FOUND',
  'GUARDIAN_ALREADY_LINKED',
  'GUARDIAN_LIMIT_REACHED',
  'GUARDIAN_HAS_STUDENTS',
  'STUDENT_NEEDS_GUARDIAN',
  'SITE_NOT_ACTIVE',
  'STUDENT_HAS_ACTIVE_ENROLLMENTS',
  'STUDENT_NOT_ACTIVE',
  'CONSENT_REQUIRED',
  'ACCOUNT_ALREADY_EXISTS',
  'ACCOUNT_NOT_FOUND',
  'INVALID_IMAGE',
  'STORAGE_UNAVAILABLE',
  // B7 · groups, schedules, fee plans, enrollments
  'GROUP_NAME_TAKEN',
  'GROUP_NOT_ACTIVE',
  'GROUP_FULL',
  'GROUP_HAS_ACTIVE_ENROLLMENTS',
  'SCHEDULE_OVERLAP',
  'SCHEDULE_LIMIT_REACHED',
  'FEE_PLAN_NAME_TAKEN',
  'FEE_PLAN_NOT_ACTIVE',
  'FEE_PLAN_IN_USE',
  'ENROLLMENT_ALREADY_EXISTS',
  'ENROLLMENT_SITE_MISMATCH',
  'ENROLLMENT_ENDED',
  'STUDENT_OUT_OF_CATEGORY',
  // B8 · QR and attendance
  'QR_INVALID',
  'QR_REVOKED',
  'NO_CLASS_NOW',
  'NOT_ENROLLED',
  'ATTENDANCE_ALREADY_RECORDED',
  'CLIENT_REF_CONFLICT',
  // B9 · offline sync
  'OFFLINE_CAPTURE_TOO_OLD',
  'OFFLINE_CAPTURE_IN_FUTURE',
  // B10 · billing, payments, class cancellations
  'CHARGE_NOT_OPEN',
  'PAYMENT_ALREADY_VOIDED',
  'ENROLLMENT_NOT_BILLABLE',
  'CLASS_ALREADY_CANCELLED',
  'NO_CLASS_ON_DATE',
  'CANCELLATION_REVOKED',
  'MAKEUP_CREDIT_UNAVAILABLE',
  // B11 · notifications and email outbox
  'EMAIL_NOT_RETRYABLE',
  // B12 · reports
  'REPORT_TOO_LARGE',
  // B13 · client feedback: payment plans, uniforms, leaves, debt emails, unenrolled QR
  'INSTALLMENTS_INVALID',
  'UNIFORM_ALREADY_DELIVERED',
  'DELIVERY_REVOKED',
  'LEAVE_OVERLAP',
  'LEAVE_HAS_ATTENDANCE',
  'LEAVE_NOT_OPEN',
  'STUDENT_ON_LEAVE',
  'STUDENT_NOT_ENROLLED',
  'ENROLLMENT_PAUSED',
  'NO_OVERDUE_DEBT',
  'GUARDIAN_WITHOUT_EMAIL',
  'EMAIL_TEMPLATE_DISABLED',
  // B15 · bulk load from Excel
  'IMPORT_FILE_INVALID',
  'IMPORT_PREVIEW_MISMATCH',
  'IMPORT_ALREADY_APPLIED',
  'IMPORT_NOTHING_TO_LOAD',
  // B17 · plans, subscription, academy legal profile and legal acceptance
  'SUBSCRIPTION_SUSPENDED',
  'PLAN_STUDENT_LIMIT',
  'LICENSE_INVALID',
  'LICENSE_INSTANCE_MISMATCH',
  'LICENSE_OUTDATED',
  'LICENSE_CUSTOMER_MISMATCH',
  'LICENSE_NOT_CONFIGURED',
  'ACADEMY_PROFILE_REQUIRED',
  'LEGAL_DOCUMENT_CHANGED',
  'LEGAL_ACCEPTANCE_REQUIRED',
  'LEGAL_TEMPLATE_INCOMPLETE',
  // B19 · retention: anonymized people are never restored
  'PERSON_ANONYMIZED',
  // B37 · debt reminders by WhatsApp (wa.me)
  'GUARDIAN_WITHOUT_WHATSAPP',
  // B40 · multitenant: no academy at this subdomain
  'ACADEMY_NOT_FOUND',
  // F41 · instant trial (server to server: the site turns them into its own messages)
  'SUBDOMAIN_TAKEN',
  'TRIAL_NOT_AVAILABLE',
  'INVALID_SIGNUP_TOKEN',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const PROBLEM_CONTENT_TYPE = 'application/problem+json';

/** Problem type URI for a code, e.g. `VALIDATION_FAILED` -> `urn:alq:problem:validation-failed`. */
export function problemType(code: ErrorCode): string {
  return `urn:alq:problem:${code.toLowerCase().replaceAll('_', '-')}`;
}

export const ProblemFieldErrorSchema = z.object({
  path: z.string(),
  message: z.string(),
});

/** RFC 9457 problem details as emitted by the API (plus `code`, `requestId` and optional extensions). */
export const ProblemDetailsSchema = z
  .object({
    type: z.string(),
    title: z.string(),
    status: z.int().min(400).max(599),
    detail: z.string().optional(),
    instance: z.string().optional(),
    code: z.enum(ERROR_CODES),
    requestId: z.string().optional(),
    errors: z.array(ProblemFieldErrorSchema).optional(),
  })
  .catchall(z.unknown());

export type ProblemFieldError = z.infer<typeof ProblemFieldErrorSchema>;
export type ProblemDetails = z.infer<typeof ProblemDetailsSchema>;

/** Narrowing helper for API clients (e.g. the web api-client). */
export function isProblemDetails(value: unknown): value is ProblemDetails {
  return ProblemDetailsSchema.safeParse(value).success;
}
