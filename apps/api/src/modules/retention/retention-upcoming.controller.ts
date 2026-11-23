import {
  type RetentionUpcomingDto,
  type RetentionUpcomingQuery,
  RetentionUpcomingQuerySchema,
} from '@alq/shared';
import { Controller, Get, Query } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import { Ctx, Permission } from '../../common/auth/decorators.js';
import { RetentionUpcomingService } from './retention-upcoming.service.js';

/** F24 · who the retention job will anonymize (B19 notice gives only the count and date). */
@Controller('retention')
export class RetentionController {
  constructor(private readonly upcoming: RetentionUpcomingService) {}

  @Get('upcoming')
  @Permission('retention', 'read')
  list(
    @Ctx() ctx: AccessContext,
    @Query({ schema: RetentionUpcomingQuerySchema }) query: RetentionUpcomingQuery,
  ): Promise<RetentionUpcomingDto> {
    return this.upcoming.list(ctx, query);
  }
}
