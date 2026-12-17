import {
  type ErrorCode,
  type ProblemDetails,
  type ProblemFieldError,
  problemType,
} from '@alq/shared';
import { HttpException, HttpStatus } from '@nestjs/common';
import { AppException } from './app.exception.js';

export interface MappedProblem {
  status: number;
  body: ProblemDetails;
  /** true for unexpected failures that must be logged with the stack trace. */
  unexpected: boolean;
}

export interface ProblemContext {
  instance: string;
  requestId?: string;
}

const TITLES: Record<ErrorCode, string> = {
  BAD_REQUEST: 'Bad request',
  VALIDATION_FAILED: 'Validation failed',
  MALFORMED_JSON: 'Malformed JSON body',
  UNAUTHORIZED: 'Authentication required',
  FORBIDDEN: 'Access denied',
  NOT_FOUND: 'Resource not found',
  METHOD_NOT_ALLOWED: 'Method not allowed',
  CONFLICT: 'Conflict',
  UNIQUE_VIOLATION: 'Duplicate value',
  FOREIGN_KEY_VIOLATION: 'Related record conflict',
  PAYLOAD_TOO_LARGE: 'Payload too large',
  UNSUPPORTED_MEDIA_TYPE: 'Unsupported media type',
  RATE_LIMITED: 'Too many requests',
  INTERNAL_ERROR: 'Internal server error',
  SERVICE_UNAVAILABLE: 'Service unavailable',
  DATABASE_UNAVAILABLE: 'Database unavailable',
  INVALID_CREDENTIALS: 'Invalid credentials',
  SESSION_INVALID: 'Session expired or invalid',
  PASSWORD_CHANGE_REQUIRED: 'Password change required',
  PASSWORD_REUSE: 'Password reuse not allowed',
  INVALID_RESET_TOKEN: 'Invalid or expired reset token',
  READ_ONLY_ROLE: 'Read-only role',
  SITE_REQUIRED: 'Site selection required',
  SITE_FORBIDDEN: 'Site not allowed',
  ORIGIN_MISMATCH: 'Cross-origin request rejected',
  DEVICE_REVOKED: 'Device revoked',
  DEVICE_CONFLICT: 'Device belongs to another user',
  SITE_CODE_TAKEN: 'Site code already taken',
  SITE_HAS_ACTIVE_STUDENTS: 'Site has active students',
  USER_ALREADY_EXISTS: 'User already exists',
  LAST_SYSTEM_ADMIN: 'Cannot remove the last system administrator',
  CANNOT_MODIFY_SELF: 'Cannot modify own account',
  USER_ROLE_NOT_MANAGED: 'User role not managed here',
  INVALID_SITE_ASSIGNMENT: 'Invalid site assignment',
  STUDENT_ALREADY_EXISTS: 'Student already exists',
  GUARDIAN_ALREADY_EXISTS: 'Guardian already exists',
  GUARDIAN_NOT_FOUND: 'Guardian not found',
  GUARDIAN_ALREADY_LINKED: 'Guardian already linked',
  GUARDIAN_LIMIT_REACHED: 'Too many guardians',
  GUARDIAN_HAS_STUDENTS: 'Guardian has students',
  STUDENT_NEEDS_GUARDIAN: 'Student needs a guardian',
  SITE_NOT_ACTIVE: 'Site is not active',
  STUDENT_HAS_ACTIVE_ENROLLMENTS: 'Student has active enrollments',
  STUDENT_NOT_ACTIVE: 'Student is not active',
  CONSENT_REQUIRED: 'Guardian consent required',
  ACCOUNT_ALREADY_EXISTS: 'Account already exists',
  ACCOUNT_NOT_FOUND: 'Account not found',
  INVALID_IMAGE: 'Invalid image',
  STORAGE_UNAVAILABLE: 'File storage unavailable',
  GROUP_NAME_TAKEN: 'Group name already used',
  GROUP_NOT_ACTIVE: 'Group not active',
  GROUP_FULL: 'Group is full',
  GROUP_HAS_ACTIVE_ENROLLMENTS: 'Group has open enrollments',
  SCHEDULE_OVERLAP: 'Schedule overlaps',
  SCHEDULE_LIMIT_REACHED: 'Schedule limit reached',
  FEE_PLAN_NAME_TAKEN: 'Fee plan name already used',
  FEE_PLAN_NOT_ACTIVE: 'Fee plan not active',
  FEE_PLAN_IN_USE: 'Fee plan in use',
  ENROLLMENT_ALREADY_EXISTS: 'Enrollment already exists',
  ENROLLMENT_SITE_MISMATCH: 'Enrollment site mismatch',
  ENROLLMENT_ENDED: 'Enrollment ended',
  STUDENT_OUT_OF_CATEGORY: 'Student out of category',
  QR_INVALID: 'Invalid QR code',
  QR_REVOKED: 'QR code replaced',
  NO_CLASS_NOW: 'No class at this time',
  NOT_ENROLLED: 'Student not enrolled',
  ATTENDANCE_ALREADY_RECORDED: 'Attendance already recorded',
  CLIENT_REF_CONFLICT: 'Client reference already used',
  OFFLINE_CAPTURE_TOO_OLD: 'Offline capture too old',
  OFFLINE_CAPTURE_IN_FUTURE: 'Offline capture in the future',
  CHARGE_NOT_OPEN: 'Charge is not open',
  PAYMENT_ALREADY_VOIDED: 'Payment already voided',
  ENROLLMENT_NOT_BILLABLE: 'Enrollment is not billable',
  CLASS_ALREADY_CANCELLED: 'Class already cancelled',
  NO_CLASS_ON_DATE: 'No class on that date',
  CANCELLATION_REVOKED: 'Cancellation already revoked',
  MAKEUP_CREDIT_UNAVAILABLE: 'Makeup credit not available',
  EMAIL_NOT_RETRYABLE: 'Email cannot be retried',
  REPORT_TOO_LARGE: 'Report too large',
  INSTALLMENTS_INVALID: 'Invalid payment plan',
  UNIFORM_ALREADY_DELIVERED: 'Uniform already delivered',
  DELIVERY_REVOKED: 'Delivery already revoked',
  LEAVE_OVERLAP: 'Leave overlaps another one',
  LEAVE_HAS_ATTENDANCE: 'Attendance recorded during the leave',
  LEAVE_NOT_OPEN: 'Leave can no longer be changed',
  STUDENT_ON_LEAVE: 'Student on leave',
  STUDENT_NOT_ENROLLED: 'Student not enrolled',
  ENROLLMENT_PAUSED: 'Enrollment paused',
  NO_OVERDUE_DEBT: 'No overdue debt',
  GUARDIAN_WITHOUT_EMAIL: 'No guardian to notify',
  EMAIL_TEMPLATE_DISABLED: 'Email template disabled',
  IMPORT_FILE_INVALID: 'Import file invalid',
  IMPORT_PREVIEW_MISMATCH: 'File differs from the preview',
  IMPORT_ALREADY_APPLIED: 'File already loaded',
  IMPORT_NOTHING_TO_LOAD: 'Nothing to load',
  SUBSCRIPTION_SUSPENDED: 'Subscription suspended',
  PLAN_STUDENT_LIMIT: 'Student limit of the plan reached',
  LICENSE_INVALID: 'Invalid license',
  LICENSE_INSTANCE_MISMATCH: 'License issued for another installation',
  LICENSE_OUTDATED: 'License older than the current one',
  LICENSE_CUSTOMER_MISMATCH: 'License issued for another customer',
  LICENSE_NOT_CONFIGURED: 'Licenses are not configured',
  ACADEMY_PROFILE_REQUIRED: 'Academy legal profile required',
  LEGAL_DOCUMENT_CHANGED: 'Legal document changed',
  LEGAL_ACCEPTANCE_REQUIRED: 'Legal documents must be accepted',
  LEGAL_TEMPLATE_INCOMPLETE: 'Legal templates are incomplete',
  PERSON_ANONYMIZED: 'Personal data anonymized',
  GUARDIAN_WITHOUT_WHATSAPP: 'Guardian without WhatsApp number',
  ACADEMY_NOT_FOUND: 'Academy not found',
  SUBDOMAIN_TAKEN: 'Subdomain already taken',
  TRIAL_NOT_AVAILABLE: 'Instant trial not available',
  INVALID_SIGNUP_TOKEN: 'Invalid or expired signup link',
};

const CODE_BY_STATUS: Record<number, ErrorCode> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  422: 'VALIDATION_FAILED',
  429: 'RATE_LIMITED',
  503: 'SERVICE_UNAVAILABLE',
};

/** Prisma known-request errors that are safe to expose as client errors. */
const PRISMA_CODES: Record<string, { status: number; code: ErrorCode; detail: string }> = {
  P2002: {
    status: 409,
    code: 'UNIQUE_VIOLATION',
    detail: 'A record with this value already exists.',
  },
  P2003: {
    status: 409,
    code: 'FOREIGN_KEY_VIOLATION',
    detail: 'The operation conflicts with a related record.',
  },
  P2025: { status: 404, code: 'NOT_FOUND', detail: 'The requested record was not found.' },
  P2034: { status: 409, code: 'CONFLICT', detail: 'Concurrent update detected. Please retry.' },
};

/** Prisma errors meaning the database cannot be reached. */
const PRISMA_UNAVAILABLE = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2024']);

function build(
  status: number,
  code: ErrorCode,
  ctx: ProblemContext,
  extra: Partial<ProblemDetails> = {},
  unexpected = false,
): MappedProblem {
  const reserved = {
    type: problemType(code),
    title: TITLES[code],
    status,
    code,
    instance: ctx.instance,
    ...(ctx.requestId ? { requestId: ctx.requestId } : {}),
  };
  // Reserved members are applied last so extensions can never override them
  // (the leading copy only fixes the JSON key order: type, title, status first).
  const body: ProblemDetails = Object.assign(
    { type: reserved.type, title: reserved.title, status },
    extra,
    reserved,
  );
  return { status, body, unexpected };
}

function stringProp(value: unknown, key: string): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const prop = (value as Record<string, unknown>)[key];
  return typeof prop === 'string' ? prop : undefined;
}

/** Nest built-in HttpException detail: only plain string messages, never echoed URLs. */
function httpDetail(exception: HttpException, status: number): string | undefined {
  if (status === 404) return undefined; // "Cannot GET /path?query" would echo the URL
  const response = exception.getResponse();
  const message = typeof response === 'string' ? response : stringProp(response, 'message');
  // Never echo JSON.parse messages: V8 quotes part of the request body in them.
  if (!message || message.length > 200 || /JSON/.test(message)) return undefined;
  return message;
}

/**
 * Converts anything thrown in a request into an RFC 9457 problem. Unexpected errors never
 * leak their message or stack to the client.
 */
export function toProblem(exception: unknown, ctx: ProblemContext): MappedProblem {
  if (exception instanceof AppException) {
    return build(exception.getStatus(), exception.code, ctx, {
      ...exception.extensions,
      ...(exception.detail ? { detail: exception.detail } : {}),
      ...(exception.errors ? { errors: exception.errors } : {}),
    });
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    if (status >= 500) return build(status, 'INTERNAL_ERROR', ctx, {}, true);
    const code = CODE_BY_STATUS[status] ?? 'BAD_REQUEST';
    const detail = httpDetail(exception, status);
    return build(status, code, ctx, detail ? { detail } : {});
  }

  const prismaCode = stringProp(exception, 'code');
  const name = exception instanceof Error ? exception.name : '';
  if (prismaCode && name.startsWith('PrismaClient')) {
    const known = PRISMA_CODES[prismaCode];
    if (known) return build(known.status, known.code, ctx, { detail: known.detail });
    if (PRISMA_UNAVAILABLE.has(prismaCode)) {
      return build(HttpStatus.SERVICE_UNAVAILABLE, 'DATABASE_UNAVAILABLE', ctx, {}, true);
    }
  }
  if (name === 'PrismaClientInitializationError') {
    return build(HttpStatus.SERVICE_UNAVAILABLE, 'DATABASE_UNAVAILABLE', ctx, {}, true);
  }
  // B39: work without an academy (deployment academy not resolved, or a bug that runs outside
  // a scope). Fails closed and is logged; never says which academy was involved.
  if (name === 'AcademyContextError') {
    return build(HttpStatus.SERVICE_UNAVAILABLE, 'SERVICE_UNAVAILABLE', ctx, {}, true);
  }

  return build(HttpStatus.INTERNAL_SERVER_ERROR, 'INTERNAL_ERROR', ctx, {}, true);
}

export function fieldErrorsFromIssues(
  issues: ReadonlyArray<{
    message: string;
    path?: ReadonlyArray<PropertyKey | { key: PropertyKey }>;
  }>,
): ProblemFieldError[] {
  return issues.map((issue) => ({
    path: (issue.path ?? [])
      .map((segment) =>
        String(typeof segment === 'object' && segment !== null ? segment.key : segment),
      )
      .join('.'),
    message: issue.message,
  }));
}
