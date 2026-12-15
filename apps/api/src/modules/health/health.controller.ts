import { APP_TIMEZONE } from '@alq/shared';
import { Controller, Get, HttpStatus } from '@nestjs/common';
import { Public, WithoutAcademy } from '../../common/auth/decorators.js';
import { AppException } from '../../common/errors/app.exception.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { HealthService, type ReadinessReport } from './health.service.js';

export interface HealthResponse {
  status: 'ok';
  service: 'api';
  timezone: string;
  time: string;
}

export type ReadinessResponse = ReadinessReport & { time: string };

@Controller('health')
@Public()
@WithoutAcademy()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  /** Liveness: the process answers. No dependencies are touched. */
  @Get()
  check(): HealthResponse {
    return { status: 'ok', service: 'api', timezone: APP_TIMEZONE, time: new Date().toISOString() };
  }

  /** Readiness: 200 `ok`/`degraded`, or 503 DATABASE_UNAVAILABLE problem with the checks. */
  @Get('ready')
  @RateLimit({ name: 'health-ready', limit: 60, windowSeconds: 60 })
  async ready(): Promise<ReadinessResponse> {
    const report = await this.health.readiness();
    if (report.status === 'down') {
      throw new AppException(HttpStatus.SERVICE_UNAVAILABLE, 'DATABASE_UNAVAILABLE', {
        detail: 'The database is not reachable.',
        extensions: { checks: report.checks },
      });
    }
    return { ...report, time: new Date().toISOString() };
  }
}
