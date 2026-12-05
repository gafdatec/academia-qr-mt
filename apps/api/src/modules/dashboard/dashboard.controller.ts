import { type DashboardQuery, DashboardQuerySchema, type DashboardSummary } from '@alq/shared';
import { Controller, Get, Query } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import { Ctx, Permission } from '../../common/auth/decorators.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { DashboardService } from './dashboard.service.js';

/** Admin dashboard numbers (staff, site scope with `x-site-id`). */
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @Permission('reports', 'read')
  @RateLimit({ name: 'dashboard', limit: 300, windowSeconds: 900, by: 'user' })
  get(
    @Ctx() ctx: AccessContext,
    @Query({ schema: DashboardQuerySchema }) query: DashboardQuery,
  ): Promise<DashboardSummary> {
    return this.dashboard.summary(ctx, query.date, query.period);
  }
}
