import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { academyUrl } from '../../infra/prisma/academy-url.js';
import { AppException } from '../errors/app.exception.js';
import { SAFE_METHODS } from './request-meta.js';

/**
 * Global guard #2 — CSRF defense in depth on top of SameSite=Lax cookies: state-changing
 * requests coming from another origin are rejected. Requests without `Origin` (curl, server to
 * server, Vercel cron) are not browser cross-site requests and pass. B40: in a pool the only
 * origin allowed is the subdomain of the request's academy (never another academy's).
 */
@Injectable()
export class OriginGuard implements CanActivate {
  /** Local Swagger UI (dev only) posts from the API's own origin. */
  private readonly swagger: string | null;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.swagger = config.NODE_ENV === 'development' ? `http://localhost:${config.PORT}` : null;
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(req.method)) return true;
    const origin = req.headers.origin;
    const fetchSite = req.headers['sec-fetch-site'];
    const crossOrigin =
      (typeof origin === 'string' && !this.allowed(origin)) || fetchSite === 'cross-site';
    if (crossOrigin) {
      throw new AppException(HttpStatus.FORBIDDEN, 'ORIGIN_MISMATCH', {
        detail: 'Cross-origin requests are not allowed.',
      });
    }
    return true;
  }

  private allowed(origin: string): boolean {
    return origin === new URL(academyUrl(this.config)).origin || origin === this.swagger;
  }
}
