import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import type { AuthenticatedRequest } from '../auth/access-context.js';
import { AppException } from '../errors/app.exception.js';
import { type RateLimitRule, RateLimitService } from './rate-limit.service.js';

export const RATE_LIMIT_KEY = 'alq:rate-limit';

export interface RateLimitOptions extends RateLimitRule {
  /** `ip` (default) or `user` (authenticated caller; falls back to ip on public routes). */
  by?: 'ip' | 'user';
}

/** Per-route limit, e.g. `@RateLimit({ name: 'login', limit: 20, windowSeconds: 900 })`. */
export const RateLimit = (options: RateLimitOptions) => SetMetadata(RATE_LIMIT_KEY, options);

/** Throws 429 RATE_LIMITED with `Retry-After` when a limit is exceeded. */
export function rateLimited(res: Response | undefined, retryAfterSeconds: number): AppException {
  res?.setHeader('Retry-After', String(retryAfterSeconds));
  return new AppException(HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED', {
    detail: 'Too many requests. Try again later.',
    extensions: { retryAfter: retryAfterSeconds },
  });
}

/** Global guard (runs after AuthGuard so `by: 'user'` can use the session). */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.reflector.getAllAndOverride<RateLimitOptions>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!options) return true;
    const http = context.switchToHttp();
    const req = http.getRequest<AuthenticatedRequest>();
    const identity =
      options.by === 'user' && req.auth ? `u:${req.auth.userId}` : `ip:${req.ip ?? 'unknown'}`;
    const result = await this.limiter.hit(options, identity);
    if (!result.allowed) throw rateLimited(http.getResponse<Response>(), result.retryAfterSeconds);
    return true;
  }
}
