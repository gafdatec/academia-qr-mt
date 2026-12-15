import { runInRequestScope } from '@alq/database';
import { Injectable, Logger, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { DeploymentAcademy } from './deployment-academy.service.js';

/**
 * B39 (ADR-0001 §4) · opens the academy scope of every request (AsyncLocalStorage) before any
 * guard runs. Provisional academy: the deployment's; AuthGuard binds it to the academy of the
 * caller's session (signed `aid` claim, checked against the session row by RLS). If the
 * deployment academy cannot be resolved (database down) the request still runs without one:
 * health checks answer, and anything that touches an academy table fails closed (503).
 */
@Injectable()
export class AcademyContextMiddleware implements NestMiddleware {
  private readonly logger = new Logger(AcademyContextMiddleware.name);

  constructor(private readonly deployment: DeploymentAcademy) {}

  use(_req: Request, _res: Response, next: NextFunction): void {
    const cached = this.deployment.peek();
    if (cached) {
      runInRequestScope(cached, next);
      return;
    }
    this.deployment.id().then(
      (id) => runInRequestScope(id, next),
      (error: unknown) => {
        this.logger.warn(
          `deployment academy unavailable (${error instanceof Error ? error.name : 'Error'})`,
        );
        runInRequestScope(null, next);
      },
    );
  }
}
