import { bindAcademy } from '@alq/database';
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
 * Global guard #2 (after OriginGuard): every route needs a valid session unless `@Public()`.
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
    // B39: the rest of the request runs for the academy of the session. The session row is
    // read under that academy (RLS), so a token whose `aid` does not match its session fails.
    if (claims) bindAcademy(claims.academyId);
    const ctx = claims ? await this.loader.load(claims) : null;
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
