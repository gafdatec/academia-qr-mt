import { type ErrorCode, STAFF_ROLES, type StaffRole, type UserRole } from '@alq/shared';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';

/**
 * Pure business rules of user management (no I/O, unit tested). The services load the data,
 * call these, and run the writes inside one transaction.
 */

/** pg_advisory_xact_lock key shared by every operation that may remove an active SYSTEM_ADMIN. */
export const SYSTEM_ADMIN_LOCK_KEY = 5_020_501;

export function isStaffRole(role: UserRole): role is StaffRole {
  return (STAFF_ROLES as readonly UserRole[]).includes(role);
}

function conflict(code: ErrorCode, detail: string): AppException {
  return new AppException(HttpStatus.CONFLICT, code, { detail });
}

/** Keys an admin may change on GUARDIAN/STUDENT accounts here (their profile lives in B6). */
const NON_STAFF_KEYS: ReadonlySet<string> = new Set(['status']);
/** Keys a SYSTEM_ADMIN may change on their own account. */
const SELF_KEYS: ReadonlySet<string> = new Set(['firstName', 'lastName', 'phone', 'email']);

export function assertEditableKeys(
  target: { id: string; role: UserRole },
  actorId: string,
  keys: readonly string[],
): void {
  if (!isStaffRole(target.role) && keys.some((k) => !NON_STAFF_KEYS.has(k))) {
    throw conflict(
      'USER_ROLE_NOT_MANAGED',
      'Guardian and student accounts are managed with their person record.',
    );
  }
  if (target.id === actorId && keys.some((k) => !SELF_KEYS.has(k))) {
    throw conflict('CANNOT_MODIFY_SELF', 'You cannot change your own role, status or sites.');
  }
}

export function assertNotSelf(targetId: string, actorId: string): void {
  if (targetId === actorId) {
    throw conflict('CANNOT_MODIFY_SELF', 'This action cannot be applied to your own account.');
  }
}

export function assertStaff(role: UserRole): void {
  if (!isStaffRole(role)) {
    throw conflict(
      'USER_ROLE_NOT_MANAGED',
      'Guardian and student accounts are managed with their person record.',
    );
  }
}

/**
 * Site assignments after a change. SITE_ADMIN keeps (or receives) ≥1 site; any other staff
 * role ends with none. `requested` = `siteIds` from the request (undefined = not sent).
 */
export function resolveSiteIds(
  nextRole: StaffRole,
  current: readonly string[],
  requested: readonly string[] | undefined,
): string[] {
  if (nextRole !== 'SITE_ADMIN') {
    if (requested && requested.length > 0) throw invalidSites('Only SITE_ADMIN takes sites.');
    return [];
  }
  const next = [...(requested ?? current)].sort();
  if (next.length === 0) throw invalidSites('A SITE_ADMIN needs at least one site.');
  return next;
}

export function invalidSites(detail: string): AppException {
  return new AppException(HttpStatus.BAD_REQUEST, 'INVALID_SITE_ASSIGNMENT', {
    detail,
    errors: [{ path: 'siteIds', message: detail }],
  });
}

export function sameIds(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const sb = [...b].sort();
  return [...a].sort().every((v, i) => v === sb[i]);
}

/** True when the change takes an ACTIVE SYSTEM_ADMIN out of that state (role, status or deletion). */
export function removesActiveSystemAdmin(
  current: { role: UserRole; status: string; deletedAt: Date | null },
  next: { role: UserRole; status: string; deleted: boolean },
): boolean {
  const wasActiveAdmin =
    current.role === 'SYSTEM_ADMIN' && current.status === 'ACTIVE' && !current.deletedAt;
  const staysActiveAdmin =
    next.role === 'SYSTEM_ADMIN' && next.status === 'ACTIVE' && !next.deleted;
  return wasActiveAdmin && !staysActiveAdmin;
}

/** `activeSystemAdmins` must be counted under SYSTEM_ADMIN_LOCK_KEY in the same transaction. */
export function assertKeepsASystemAdmin(activeSystemAdmins: number): void {
  if (activeSystemAdmins <= 1) {
    throw conflict('LAST_SYSTEM_ADMIN', 'The system must keep at least one active SYSTEM_ADMIN.');
  }
}
