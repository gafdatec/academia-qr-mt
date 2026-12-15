import { runGlobal, runInAcademy } from '@alq/database';
import { ACADEMY_HEADER } from '@alq/shared';
import { Inject, Injectable, Logger, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.schema.js';
import { AcademyDirectory, type ResolvedAcademy } from './academy-directory.service.js';
import { DeploymentAcademy } from './deployment-academy.service.js';

/** Why a request has no academy (read by AcademyGuard). */
export interface AcademyRequest extends Request {
  /** `absent` (pool): the request names no academy; only the scheduler may do that (B41). */
  academyMissing?: 'absent' | 'unknown' | 'unavailable';
}

/**
 * B39/B40 (ADR-0001 §4) · opens the academy scope of every request (AsyncLocalStorage) before any
 * guard runs. Pool: the academy of the `X-Academy` subdomain. Dedicated: the deployment's, the
 * header is ignored. Nothing later in the request changes it: AuthGuard refuses a session of
 * another academy. Without an academy the request still runs in a global scope, so health checks
 * answer; AcademyGuard stops everything else and academy tables fail closed.
 */
@Injectable()
export class AcademyContextMiddleware implements NestMiddleware {
  private readonly logger = new Logger(AcademyContextMiddleware.name);

  constructor(
    private readonly deployment: DeploymentAcademy,
    private readonly directory: AcademyDirectory,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  use(req: AcademyRequest, _res: Response, next: NextFunction): void {
    const cached = this.deployment.peek();
    if (cached) {
      runInAcademy(cached, next);
      return;
    }
    this.resolve(req).then(
      (academy) => {
        if (academy) {
          runInAcademy(academy.id, next, academy.slug, academy.name);
          return;
        }
        req.academyMissing = req.headers[ACADEMY_HEADER] === undefined ? 'absent' : 'unknown';
        runGlobal('request for an unknown academy', next);
      },
      (error: unknown) => {
        this.logger.warn(`academy unavailable (${error instanceof Error ? error.name : 'Error'})`);
        req.academyMissing = 'unavailable';
        runGlobal('request without a resolved academy', next);
      },
    );
  }

  private async resolve(
    req: Request,
  ): Promise<ResolvedAcademy | { id: string; slug: null; name: null } | null> {
    if (this.config.TENANCY_MODE !== 'pool') {
      return { id: await this.deployment.id(), slug: null, name: null };
    }
    const slug = req.headers[ACADEMY_HEADER];
    return typeof slug === 'string' ? this.directory.resolve(slug) : null;
  }
}
