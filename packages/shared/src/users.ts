import { z } from 'zod';
import { PageQuerySchema, USER_ROLES, type UserRole } from './auth.js';
import { STAFF_ROLES } from './permissions.js';
import { BooleanQuerySchema, cleanText, EmailSchema, PhoneSchema } from './text.js';

export const USER_STATUSES = ['ACTIVE', 'INACTIVE', 'LOCKED'] as const;
export type UserStatusName = (typeof USER_STATUSES)[number];
/** Statuses an administrator may set (LOCKED comes from failed logins). */
export const SETTABLE_USER_STATUSES = ['ACTIVE', 'INACTIVE'] as const;

const SiteIdsSchema = z
  .array(z.uuid())
  .max(20)
  .refine((ids) => new Set(ids).size === ids.length, { message: 'must not repeat sites' });

/**
 * Staff accounts only (GUARDIAN/STUDENT accounts are created with their person in B6).
 * SITE_ADMIN needs at least one site; the other staff roles see every site and take none.
 */
export const UserCreateSchema = z
  .object({
    email: EmailSchema,
    firstName: cleanText(2, 80),
    lastName: cleanText(2, 80),
    phone: PhoneSchema.nullable().optional(),
    role: z.enum(STAFF_ROLES),
    siteIds: SiteIdsSchema.default([]),
  })
  .strict()
  .refine((v) => (v.role === 'SITE_ADMIN' ? v.siteIds.length > 0 : v.siteIds.length === 0), {
    message: 'SITE_ADMIN needs at least one site; other roles take none',
    path: ['siteIds'],
  });
export type UserCreateInput = z.input<typeof UserCreateSchema>;
export type UserCreateData = z.output<typeof UserCreateSchema>;

/** Partial update; cross-field rules that depend on the stored user live in the API. */
export const UserUpdateSchema = z
  .object({
    email: EmailSchema,
    firstName: cleanText(2, 80),
    lastName: cleanText(2, 80),
    phone: PhoneSchema.nullable(),
    role: z.enum(STAFF_ROLES),
    status: z.enum(SETTABLE_USER_STATUSES),
    siteIds: SiteIdsSchema,
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing to update' });
export type UserUpdateInput = z.input<typeof UserUpdateSchema>;
export type UserUpdateData = z.output<typeof UserUpdateSchema>;

export const UserListQuerySchema = PageQuerySchema.extend({
  q: z.string().trim().min(1).max(80).optional(),
  role: z.enum(USER_ROLES).optional(),
  status: z.enum(USER_STATUSES).optional(),
  siteId: z.uuid().optional(),
  includeDeleted: BooleanQuerySchema,
});
export type UserListQuery = z.output<typeof UserListQuerySchema>;

export interface UserSiteRef {
  id: string;
  code: string;
  name: string;
}

/** Never carries the password hash. `sites` = assignments to non-deleted sites. */
export interface UserDto {
  id: string;
  username: string;
  email: string | null;
  role: UserRole;
  status: UserStatusName;
  firstName: string;
  lastName: string;
  phone: string | null;
  mustChangePassword: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  sites: UserSiteRef[];
}

/** The temporary password is returned ONCE (never stored in clear, logged or audited). */
export interface UserCreatedResponse {
  user: UserDto;
  temporaryPassword: string;
}

export interface TemporaryPasswordResponse {
  temporaryPassword: string;
}
