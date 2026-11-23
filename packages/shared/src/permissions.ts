import type { UserRole } from './auth.js';

/**
 * Permission matrix (ARQUITECTURA §5) — the single source used by the API guards and by the
 * web to show/hide UI. Row-level rules ("only their site", "only their children") are applied
 * by the services through the AccessContext; this matrix answers "may this role do X at all".
 */
export const RESOURCES = [
  'sites',
  'users',
  'students',
  'guardians',
  'groups',
  'attendance',
  'billing',
  'qr',
  'search',
  'devices',
  'notifications',
  'reports',
  'audit',
  'imports',
  'subscription',
  'academy',
  'legal',
  'retention',
] as const;
export type Resource = (typeof RESOURCES)[number];

/**
 * `manage` = staff-only management of a resource whose `read`/`write` are also granted to
 * families for their own data (e.g. `/guardians/me`): declared on the route so the guard, not
 * the service, rejects families (B7). `remind` = send debt reminders by email (B13): granted to
 * every admin role, the ONLY write of the read-only GENERAL_ADMIN.
 */
export const PERMISSION_ACTIONS = ['read', 'write', 'revoke', 'manage', 'remind'] as const;
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

export const STAFF_ROLES = ['SYSTEM_ADMIN', 'GENERAL_ADMIN', 'SITE_ADMIN'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
const MANAGERS = ['SYSTEM_ADMIN', 'SITE_ADMIN'] as const;
const EVERYONE = ['SYSTEM_ADMIN', 'GENERAL_ADMIN', 'SITE_ADMIN', 'GUARDIAN', 'STUDENT'] as const;

export const PERMISSIONS: Readonly<
  Record<Resource, Partial<Record<PermissionAction, readonly UserRole[]>>>
> = {
  sites: { read: STAFF_ROLES, write: ['SYSTEM_ADMIN'] },
  users: { read: ['SYSTEM_ADMIN'], write: ['SYSTEM_ADMIN'] },
  students: { read: EVERYONE, write: MANAGERS },
  guardians: {
    read: [...STAFF_ROLES, 'GUARDIAN'],
    write: [...MANAGERS, 'GUARDIAN'],
    manage: MANAGERS,
  },
  // groups also covers schedules, fee plans and enrollments (families read their own schedule)
  groups: { read: EVERYONE, write: MANAGERS },
  attendance: { read: EVERYONE, write: MANAGERS },
  billing: { read: [...STAFF_ROLES, 'GUARDIAN'], write: MANAGERS, remind: STAFF_ROLES },
  qr: { read: EVERYONE, write: MANAGERS },
  search: { read: STAFF_ROLES },
  devices: { read: STAFF_ROLES, write: MANAGERS, revoke: ['SYSTEM_ADMIN'] },
  // own notifications are @SelfService; `manage` = email outbox support view (B11)
  notifications: { read: EVERYONE, write: MANAGERS, manage: ['SYSTEM_ADMIN'] },
  reports: { read: STAFF_ROLES },
  audit: { read: ['SYSTEM_ADMIN', 'GENERAL_ADMIN'] },
  // B15 bulk load from Excel: SYSTEM_ADMIN only (decision 28)
  imports: { read: ['SYSTEM_ADMIN'], write: ['SYSTEM_ADMIN'] },
  // B17: plan status for every staff role; the license is activated by the SYSTEM_ADMIN
  subscription: { read: STAFF_ROLES, write: ['SYSTEM_ADMIN'] },
  // B17 "Mi plan" details and the academy legal profile (GENERAL_ADMIN reads)
  academy: { read: ['SYSTEM_ADMIN', 'GENERAL_ADMIN'], write: ['SYSTEM_ADMIN'] },
  // B17 accepted legal documents (copies with the owner's document): SYSTEM_ADMIN only
  legal: { read: ['SYSTEM_ADMIN'], write: ['SYSTEM_ADMIN'] },
  // F24 students the retention job will anonymize: the admins who see every site (like audit)
  retention: { read: ['SYSTEM_ADMIN', 'GENERAL_ADMIN'] },
};

export function can(role: UserRole, resource: Resource, action: PermissionAction): boolean {
  return PERMISSIONS[resource][action]?.includes(role) ?? false;
}

/** Roles whose data is scoped by site (`x-site-id`). Guardians/students are scoped by ownership. */
export const STAFF_READ = STAFF_ROLES;
/** GENERAL_ADMIN can see everything but never write (defense in depth on top of the matrix). */
export const READ_ONLY_ROLES: readonly UserRole[] = ['GENERAL_ADMIN'];
/** Roles that see every site (no assignment needed). */
export const ALL_SITES_ROLES: readonly UserRole[] = ['SYSTEM_ADMIN', 'GENERAL_ADMIN'];
