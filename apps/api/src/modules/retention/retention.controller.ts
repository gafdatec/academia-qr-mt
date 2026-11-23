import { type PurgeRunQuery, PurgeRunQuerySchema, type PurgeRunResultDto } from '@alq/shared';
import { Controller, HttpCode, HttpStatus, Inject, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { assertCronSecret } from '../../common/auth/cron-auth.js';
import { Public } from '../../common/auth/decorators.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { RetentionService } from './retention.service.js';

/**
 * B19 · retention job (Railway `cron-purge`, once a day at 04:10 Lima), same
 * `Authorization: Bearer <CRON_SECRET>` as the other `/cron/*` jobs. `?dryRun=1` only counts.
 */
@Controller('cron')
export class RetentionCronController {
  constructor(
    private readonly retention: RetentionService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('purge')
  @Public()
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'cron-jobs', limit: 30, windowSeconds: 900 })
  purge(
    @Req() req: Request,
    @Query({ schema: PurgeRunQuerySchema }) query: PurgeRunQuery,
  ): Promise<PurgeRunResultDto> {
    assertCronSecret(this.config, req.headers.authorization, 'cron/purge');
    return this.retention.run(query.dryRun);
  }
}
