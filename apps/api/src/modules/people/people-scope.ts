import type { Prisma } from '@alq/database';
import { HttpStatus } from '@nestjs/common';
import { type AccessContext, isStaff, scopeWhere } from '../../common/auth/access-context.js';
import { AppException } from '../../common/errors/app.exception.js';

/** Matches no row (Prisma accepts an empty `in`). */
const NONE = { id: { in: [] as string[] } };

/**
 * Students the caller may see (deleted rows are filtered separately):
 * staff → site scope; guardian → their children; student → themselves.
 */
export function studentVisibleWhere(ctx: AccessContext): Prisma.StudentWhereInput {
  if (ctx.role === 'GUARDIAN') {
    return ctx.guardianId ? { guardians: { some: { guardianId: ctx.guardianId } } } : NONE;
  }
  if (ctx.role === 'STUDENT') return ctx.studentId ? { id: ctx.studentId } : NONE;
  return scopeWhere(ctx);
}

/**
 * Guardians the caller may see. Guardians are not bound to a site: staff see them through
 * their live children in scope. Only all-sites roles without an active site also see guardians
 * that have no live child (e.g. after their only child was deleted).
 */
export function guardianVisibleWhere(ctx: AccessContext): Prisma.GuardianWhereInput {
  if (ctx.role === 'GUARDIAN') return ctx.guardianId ? { id: ctx.guardianId } : NONE;
  const scope = scopeWhere(ctx);
  if (Object.keys(scope).length === 0) return {};
  return { students: { some: { student: { deletedAt: null, ...scope } } } };
}

/** Children of a guardian listed to the caller: staff only see those in their scope. */
export function childVisibleWhere(ctx: AccessContext): Prisma.StudentWhereInput {
  return { deletedAt: null, ...(isStaff(ctx) ? scopeWhere(ctx) : {}) };
}

/** Routes shared by several roles that only staff may use (e.g. editing any guardian). */
export function assertStaffCaller(ctx: AccessContext): void {
  if (!isStaff(ctx)) {
    throw new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN', {
      detail: 'This action is reserved to staff.',
    });
  }
}

/** Deleted rows are only listed for SYSTEM_ADMIN, and only when asked. */
export function withDeleted(ctx: AccessContext, requested: boolean): boolean {
  return requested && ctx.role === 'SYSTEM_ADMIN';
}

export function assertSystemAdmin(ctx: AccessContext): void {
  if (ctx.role !== 'SYSTEM_ADMIN') {
    throw new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN', {
      detail: 'Only a system administrator can do this.',
    });
  }
}

/** The caller's own guardian id (GUARDIAN role only): 403 for other roles. */
export function ownGuardianId(ctx: AccessContext): string {
  if (ctx.role !== 'GUARDIAN') {
    throw new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN', {
      detail: 'Only guardians have a guardian profile.',
    });
  }
  if (!ctx.guardianId) {
    throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Guardian not found.' });
  }
  return ctx.guardianId;
}
