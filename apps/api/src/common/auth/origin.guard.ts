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
import { AppException } from '../errors/app.exception.js';
import { SAFE_METHODS } from './request-meta.js';

/**
 * Global guard #1 — CSRF defense in depth on top of SameSite=Lax cookies: state-changing
 * requests coming from another origin are rejected. Requests without `Origin` (curl, server to
 * server, Vercel cron) are not browser cross-site requests and pass.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  private readonly allowed: ReadonlySet<string>;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    const origins = [new URL(config.APP_URL).origin];
    // Local Swagger UI (dev only) posts from the API's own origin.
    if (config.NODE_ENV === 'development') origins.push(`http://localhost:${config.PORT}`);
    this.allowed = new Set(origins);
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(req.method)) return true;
    const origin = req.headers.origin;
    const fetchSite = req.headers['sec-fetch-site'];
    const crossOrigin =
      (typeof origin === 'string' && !this.allowed.has(origin)) || fetchSite === 'cross-site';
    if (crossOrigin) {
      throw new AppException(HttpStatus.FORBIDDEN, 'ORIGIN_MISMATCH', {
        detail: 'Cross-origin requests are not allowed.',
      });
    }
    return true;
  }
}
