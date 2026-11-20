import type { UserRole } from '@alq/shared';
import { HttpStatus } from '@nestjs/common';
import type { Request } from 'express';
import { AppException } from '../errors/app.exception.js';

/**
 * Who is calling and what they may reach. Built by {@link AuthGuard} from the database on
 * every request (never from client input), completed by {@link SiteScopeGuard}.
 */
export interface AccessContext {
  userId: string;
  role: UserRole;
  sessionId: string;
  /** SYSTEM_ADMIN / GENERAL_ADMIN: every site. */
  allSites: boolean;
  /** SITE_ADMIN: assigned, non-deleted sites. Empty for the other roles. */
  siteIds: string[];
  /** Site chosen with `x-site-id` (validated), or the only site of a SITE_ADMIN. */
  activeSiteId: string | null;
  guardianId: string | null;
  studentId: string | null;
  mustChangePassword: boolean;
}

export type AuthenticatedRequest = Request & { auth?: AccessContext; id?: unknown };

export function isStaff(ctx: AccessContext): boolean {
  return ctx.allSites || ctx.role === 'SITE_ADMIN';
}

/** May the caller act on data of `siteId`? */
export function canAccessSite(ctx: AccessContext, siteId: string): boolean {
  if (ctx.allSites) return true;
  return ctx.role === 'SITE_ADMIN' && ctx.siteIds.includes(siteId);
}

/** Throws 403 SITE_FORBIDDEN when `siteId` (e.g. from a request body) is out of scope. */
export function assertSiteAccess(ctx: AccessContext, siteId: string): void {
  if (!canAccessSite(ctx, siteId)) {
    throw new AppException(HttpStatus.FORBIDDEN, 'SITE_FORBIDDEN', {
      detail: 'You do not have access to this site.',
    });
  }
}

export type SiteScopeWhere =
  | { siteId: string }
  | { siteId: { in: string[] } }
  | Record<string, never>;

/**
 * Prisma `where` fragment for site-owned rows (students, groups, attendances, payments...).
 * Every staff query on operational data MUST spread it: `where: { ...scopeWhere(ctx), ... }`.
 * Guardians and students are scoped by ownership instead (their services filter by
 * `guardianId` / `studentId`), so calling this for them is a programming error → 403.
 */
export function scopeWhere(ctx: AccessContext): SiteScopeWhere {
  if (ctx.activeSiteId) return { siteId: ctx.activeSiteId };
  if (ctx.allSites) return {};
  if (ctx.role === 'SITE_ADMIN') return { siteId: { in: ctx.siteIds } };
  throw new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN', {
    detail: 'This resource is not available for your role.',
  });
}

/** Site the request operates on; 400 SITE_REQUIRED when none was selected. */
export function requireActiveSite(ctx: AccessContext): string {
  if (!ctx.activeSiteId) {
    throw new AppException(HttpStatus.BAD_REQUEST, 'SITE_REQUIRED', {
      detail: 'Select a site (x-site-id header).',
    });
  }
  return ctx.activeSiteId;
}

/** Returns the context of an authenticated request (guards guarantee it exists). */
export function getAccessContext(req: AuthenticatedRequest): AccessContext {
  if (!req.auth) throw new AppException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED');
  return req.auth;
}
