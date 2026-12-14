import { z } from 'zod';

/** Mirrors the Prisma `UserRole` enum (packages/database/prisma/schema.prisma). */
export const USER_ROLES = [
  'SYSTEM_ADMIN',
  'GENERAL_ADMIN',
  'SITE_ADMIN',
  'GUARDIAN',
  'STUDENT',
] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** Header the web sends with the site chosen in the site selector. */
export const SITE_HEADER = 'x-site-id';

/** Cookie names (httpOnly, SameSite=Lax; Secure when APP_URL is https). */
export const ACCESS_COOKIE = 'alq_at';
export const REFRESH_COOKIE = 'alq_rt';
/** The refresh cookie is only sent to the auth endpoints. */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

export const AUTH_POLICY = {
  /** Consecutive failed logins before the account is locked. */
  maxFailedLogins: 5,
  lockMinutes: 15,
  passwordResetTtlMinutes: 30,
  passwordMinLength: 10,
  passwordMaxLength: 128,
} as const;

/** Usernames: email (staff/guardians) or document number (students). Stored lowercased. */
export const UsernameSchema = z
  .string()
  .trim()
  .min(3)
  .max(120)
  .transform((value) => value.toLowerCase());

/** Login only checks length: policy rules apply when a password is SET, not when it is used. */
const LoginPasswordSchema = z.string().min(1).max(AUTH_POLICY.passwordMaxLength);

export const PasswordSchema = z
  .string()
  .min(AUTH_POLICY.passwordMinLength, {
    message: `must have at least ${AUTH_POLICY.passwordMinLength} characters`,
  })
  .max(AUTH_POLICY.passwordMaxLength)
  .refine((value) => value.trim().length === value.length, {
    message: 'must not start or end with spaces',
  })
  .refine((value) => new Set(value).size >= 4, { message: 'is too simple' });

export const LoginSchema = z.object({
  username: UsernameSchema,
  password: LoginPasswordSchema,
});
export type LoginInput = z.infer<typeof LoginSchema>;

export const ChangePasswordSchema = z
  .object({
    currentPassword: LoginPasswordSchema,
    newPassword: PasswordSchema,
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    path: ['newPassword'],
    message: 'must be different from the current password',
  });
export type ChangePasswordInput = z.infer<typeof ChangePasswordSchema>;

export const ForgotPasswordSchema = z.object({
  email: z
    .email()
    .max(160)
    .transform((value) => value.toLowerCase()),
});
export type ForgotPasswordInput = z.infer<typeof ForgotPasswordSchema>;

export const ResetPasswordSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, { message: 'is not a valid token' }),
  newPassword: PasswordSchema,
});
export type ResetPasswordInput = z.infer<typeof ResetPasswordSchema>;

export interface MeSite {
  id: string;
  code: string;
  name: string;
}

/** `GET /api/v1/me` and the body of a successful login. */
export interface MeResponse {
  id: string;
  username: string;
  role: UserRole;
  firstName: string;
  lastName: string;
  email: string | null;
  mustChangePassword: boolean;
  /** SITE_ADMIN: assigned sites. SYSTEM/GENERAL_ADMIN: all active sites. Others: empty. */
  sites: MeSite[];
}

/** Device ids are client-generated UUID v7 (the PWA creates one per browser install). */
export const RegisterDeviceSchema = z.object({
  id: z.uuid({ version: 'v7' }),
  label: z.string().trim().min(2).max(80),
  siteId: z.uuid().optional(),
});
export type RegisterDeviceInput = z.infer<typeof RegisterDeviceSchema>;

export const PageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const DeviceListQuerySchema = PageQuerySchema.extend({
  userId: z.uuid().optional(),
  siteId: z.uuid().optional(),
  includeRevoked: z.enum(['true', 'false']).default('false'),
});
export type DeviceListQuery = z.infer<typeof DeviceListQuerySchema>;

export const AUDIT_ACTIONS = [
  'CREATE',
  'UPDATE',
  'DELETE',
  'RESTORE',
  'LOGIN',
  'LOGIN_FAILED',
  'LOGOUT',
  'PASSWORD_RESET',
  'QR_ROTATED',
  'ATTENDANCE_OVERRIDE',
  'PAYMENT_VOIDED',
  'EXPORT',
  'OFFLINE_SYNC',
  'DEVICE_REVOKED',
  'CHARGE_WAIVED',
  'CLASS_CANCELLED',
  'CHARGE_PLAN_SET',
  'UNIFORM_DELIVERED',
  'LEAVE_REGISTERED',
  'DEBT_REMINDER_SENT',
  'IMPORT',
  // B19: personal data replaced at the end of the retention period (system actor)
  'ANONYMIZE',
  // B37: a debt reminder by WhatsApp was opened (wa.me link; WhatsApp itself sends it)
  'WHATSAPP_REMINDER',
] as const;
export type AuditActionName = (typeof AUDIT_ACTIONS)[number];

export const AuditLogQuerySchema = PageQuerySchema.extend({
  action: z.enum(AUDIT_ACTIONS).optional(),
  entity: z
    .string()
    .regex(/^[a-z_]{2,40}$/)
    .optional(),
  entityId: z.string().max(64).optional(),
  actorId: z.uuid().optional(),
  siteId: z.uuid().optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
});
export type AuditLogQuery = z.infer<typeof AuditLogQuerySchema>;

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}
