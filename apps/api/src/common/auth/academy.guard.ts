import { currentAcademyScope } from '@alq/database';
import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AcademyRequest } from '../../infra/prisma/academy-context.middleware.js';
import { AppException } from '../errors/app.exception.js';
import { POOL_JOB_KEY, WITHOUT_ACADEMY_KEY } from './decorators.js';

/**
 * Global guard #1 (B40): a route needs the academy of its subdomain unless `@WithoutAcademy()`
 * (health) or a `@PoolJob()` called without any subdomain (B41). Unknown, invalid, missing and being-deleted subdomains answer the same 404; a
 * database failure answers 503, never 404.
 */
@Injectable()
export class AcademyGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (currentAcademyScope()?.academyId) return true;
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(WITHOUT_ACADEMY_KEY, targets)) return true;
    const { academyMissing } = context.switchToHttp().getRequest<AcademyRequest>();
    if (
      academyMissing === 'absent' &&
      this.reflector.getAllAndOverride<boolean>(POOL_JOB_KEY, targets)
    ) {
      return true;
    }
    if (academyMissing === 'unknown' || academyMissing === 'absent') {
      throw new AppException(HttpStatus.NOT_FOUND, 'ACADEMY_NOT_FOUND', {
        detail: 'There is no academy at this address.',
      });
    }
    throw new AppException(HttpStatus.SERVICE_UNAVAILABLE, 'DATABASE_UNAVAILABLE');
  }
}
