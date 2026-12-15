import { requireAcademyId } from '@alq/database';
import { ACCESS_COOKIE } from '@alq/shared';
import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppException } from '../errors/app.exception.js';
import type { AuthenticatedRequest } from './access-context.js';
import { AccessContextLoader } from './access-context.loader.js';
import { AccessTokenService } from './access-token.service.js';
import { PUBLIC_KEY, SELF_SERVICE_KEY } from './decorators.js';
import { readCookie } from './request-meta.js';

/**
 * Global guard #3 (after AcademyGuard and OriginGuard): every route needs a valid session unless `@Public()`.
 * 401 UNAUTHORIZED tells the web to call POST /auth/refresh once and retry.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: AccessTokenService,
    private readonly loader: AccessContextLoader,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = readCookie(req, ACCESS_COOKIE);
    const claims = token ? await this.tokens.verify(token) : null;
    // B40: a session only works in its own academy (the subdomain of the request). The session
    // row is read under that academy too (RLS), so a token with a false `aid` also fails.
    const own = claims !== null && claims.academyId === requireAcademyId();
    const ctx = own ? await this.loader.load(claims) : null;
    if (!ctx) {
      throw new AppException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', {
        detail: 'Authentication required.',
      });
    }
    req.auth = ctx;

    const selfService = this.reflector.getAllAndOverride<boolean>(SELF_SERVICE_KEY, targets);
    if (ctx.mustChangePassword && !selfService) {
      throw new AppException(HttpStatus.FORBIDDEN, 'PASSWORD_CHANGE_REQUIRED', {
        detail: 'You must change your password before continuing.',
      });
    }
    return true;
  }
}
