import { describe, expect, it, vi } from 'vitest';
import { AppException } from '../../common/errors/app.exception.js';
import { HealthController } from './health.controller.js';
import type { HealthService, ReadinessReport } from './health.service.js';

const controllerWith = (report: ReadinessReport) =>
  new HealthController({
    readiness: vi.fn().mockResolvedValue(report),
  } as unknown as HealthService);

describe('HealthController', () => {
  it('liveness returns ok with the Lima timezone and an ISO timestamp', () => {
    const result = controllerWith({ status: 'ok', checks: {} as never }).check();
    expect(result).toMatchObject({ status: 'ok', service: 'api', timezone: 'America/Lima' });
    expect(Number.isNaN(Date.parse(result.time))).toBe(false);
  });

  it('readiness returns the report when the database is up', async () => {
    const report: ReadinessReport = {
      status: 'degraded',
      checks: { database: { status: 'up', latencyMs: 3 }, redis: { status: 'down' } },
    };
    await expect(controllerWith(report).ready()).resolves.toMatchObject(report);
  });

  it('readiness throws 503 DATABASE_UNAVAILABLE with the checks when the database is down', async () => {
    const report: ReadinessReport = {
      status: 'down',
      checks: { database: { status: 'down' }, redis: { status: 'up', latencyMs: 1 } },
    };
    const error = await controllerWith(report)
      .ready()
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).getStatus()).toBe(503);
    expect((error as AppException).code).toBe('DATABASE_UNAVAILABLE');
    expect((error as AppException).extensions).toEqual({ checks: report.checks });
  });
});
