import {
  STAFF_ROLES,
  type StaffRole,
  type UserCreateInput,
  type UserDto,
  type UserRole,
  type UserUpdateInput,
} from '@alq/shared';
import { z } from 'zod';
import { emailField, optionalPhoneField, textField } from '@/lib/validation/fields';

export const MAX_USER_SITES = 20;

export function isStaffRole(role: UserRole): role is StaffRole {
  return (STAFF_ROLES as readonly UserRole[]).includes(role);
}

/** LOCKED comes from failed logins; the editable status is only active or inactive. */
export type EditableStatus = 'ACTIVE' | 'INACTIVE';
export function editableStatus(user: Pick<UserDto, 'status'>): EditableStatus {
  return user.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
}

/** A user is shown as locked while the status says so or the lock has not expired yet. */
export function isLocked(user: Pick<UserDto, 'status' | 'lockedUntil'>, now = new Date()): boolean {
  return (
    user.status === 'LOCKED' ||
    (user.lockedUntil !== null && new Date(user.lockedUntil).getTime() > now.getTime())
  );
}

const siteIdsField = z
  .array(z.uuid())
  .max(MAX_USER_SITES, { message: `Máximo ${MAX_USER_SITES} locales.` });

/** SITE_ADMIN needs at least one site; the other staff roles take none (API rule). */
function sitesMatchRole(value: { role: StaffRole; siteIds: string[] }, ctx: z.RefinementCtx) {
  if (value.role === 'SITE_ADMIN' && value.siteIds.length === 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['siteIds'],
      message: 'Elige al menos un local para el administrador de local.',
    });
  }
}

const staffFields = {
  email: emailField,
  firstName: textField('los nombres', 2, 80),
  lastName: textField('los apellidos', 2, 80),
  phone: optionalPhoneField,
  role: z.enum(STAFF_ROLES, { message: 'Elige un rol.' }),
  siteIds: siteIdsField,
};

/** One schema for create and edit; `status` is not shown on create (new users start ACTIVE). */
export const userFormSchema = z
  .object({ ...staffFields, status: z.enum(['ACTIVE', 'INACTIVE']) })
  .superRefine(sitesMatchRole);
export type UserFormInput = z.input<typeof userFormSchema>;
export type UserFormData = z.output<typeof userFormSchema>;

export function newUserFormValues(): UserFormInput {
  return {
    email: '',
    firstName: '',
    lastName: '',
    phone: '',
    role: 'SITE_ADMIN',
    siteIds: [],
    status: 'ACTIVE',
  };
}

/** Edit form values (staff users only; family accounts use the status switch). */
export function userFormValues(user: UserDto & { role: StaffRole }): UserFormInput {
  return {
    email: user.email ?? user.username,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone ?? '',
    role: user.role,
    siteIds: user.sites.map((s) => s.id),
    status: editableStatus(user),
  };
}

/** Only SITE_ADMIN carries sites; for the other roles the list is dropped. */
export function toUserCreatePayload(data: UserFormData): UserCreateInput {
  const { status: _status, ...input } = data;
  return { ...input, siteIds: data.role === 'SITE_ADMIN' ? data.siteIds : [] };
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/**
 * PATCH body with the changed fields only. On their own account an admin may change only
 * name, email and phone (the API answers 409 CANNOT_MODIFY_SELF otherwise). `siteIds` is sent
 * only when the user stays or becomes SITE_ADMIN and the set changed; changing to another role
 * makes the API drop the sites by itself.
 */
export function toUserUpdatePayload(
  user: UserDto,
  data: UserFormData,
  options: { self: boolean },
): UserUpdateInput {
  const patch: UserUpdateInput = {};
  if (data.email !== (user.email ?? user.username)) patch.email = data.email;
  if (data.firstName !== user.firstName) patch.firstName = data.firstName;
  if (data.lastName !== user.lastName) patch.lastName = data.lastName;
  if (data.phone !== user.phone) patch.phone = data.phone;
  if (options.self) return patch;

  if (data.role !== user.role) patch.role = data.role;
  if (data.status !== editableStatus(user)) patch.status = data.status;
  const currentSites = user.sites.map((s) => s.id);
  if (data.role === 'SITE_ADMIN' && (patch.role || !sameSet(data.siteIds, currentSites))) {
    patch.siteIds = data.siteIds;
  }
  return patch;
}
