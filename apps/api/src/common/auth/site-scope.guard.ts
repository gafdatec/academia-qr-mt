import { SITE_HEADER } from '@alq/shared';
import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AppException } from '../errors/app.exception.js';
import { type AuthenticatedRequest, getAccessContext, isStaff } from './access-context.js';
import { PUBLIC_KEY, REQUIRE_SITE_KEY } from './decorators.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Global guard #5 — resolves the active site from `x-site-id` and validates it against the
 * caller's scope (never trusted as sent). Guardians/students cannot pick a site.
 */
@Injectable()
export class SiteScopeGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const ctx = getAccessContext(req);

    const raw = req.headers[SITE_HEADER];
    const header = Array.isArray(raw) ? raw[0] : raw;
    if (header !== undefined && header !== '') {
      if (!UUID.test(header)) {
        throw new AppException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', {
          detail: 'Invalid site header.',
          errors: [{ path: SITE_HEADER, message: 'must be a UUID' }],
        });
      }
      const siteId = header.toLowerCase();
      if (!isStaff(ctx) || !(await this.siteAllowed(ctx.allSites, ctx.siteIds, siteId))) {
        throw forbidden();
      }
      ctx.activeSiteId = siteId;
    } else if (ctx.role === 'SITE_ADMIN' && ctx.siteIds.length === 1) {
      ctx.activeSiteId = ctx.siteIds[0] ?? null;
    }

    if (this.reflector.getAllAndOverride<boolean>(REQUIRE_SITE_KEY, targets) && !ctx.activeSiteId) {
      throw new AppException(HttpStatus.BAD_REQUEST, 'SITE_REQUIRED', {
        detail: 'Select a site (x-site-id header).',
      });
    }
    return true;
  }

  private async siteAllowed(
    allSites: boolean,
    siteIds: string[],
    siteId: string,
  ): Promise<boolean> {
    if (!allSites) return siteIds.includes(siteId); // assignments already exclude deleted sites
    const site = await this.prisma.client.site.findFirst({
      where: { id: siteId, deletedAt: null },
      select: { id: true },
    });
    return site !== null;
  }
}

function forbidden(): AppException {
  return new AppException(HttpStatus.FORBIDDEN, 'SITE_FORBIDDEN', {
    detail: 'You do not have access to this site.',
  });
}
