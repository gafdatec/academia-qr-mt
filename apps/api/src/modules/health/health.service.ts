import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RedisService } from '../../infra/redis/redis.service.js';

export type DependencyStatus = { status: 'up'; latencyMs: number } | { status: 'down' };

export interface ReadinessReport {
  status: 'ok' | 'degraded' | 'down';
  checks: { database: DependencyStatus; redis: DependencyStatus };
}

const toStatus = (latency: number | null): DependencyStatus =>
  latency === null ? { status: 'down' } : { status: 'up', latencyMs: latency };

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /**
   * Postgres is required (down => not ready). Redis is only a cache (ARQUITECTURA §10):
   * down => `degraded` but still ready.
   */
  async readiness(): Promise<ReadinessReport> {
    const [db, cache] = await Promise.all([this.prisma.ping(), this.redis.ping()]);
    const checks = { database: toStatus(db), redis: toStatus(cache) };
    const status = db === null ? 'down' : cache === null ? 'degraded' : 'ok';
    return { status, checks };
  }
}
