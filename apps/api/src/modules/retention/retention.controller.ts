import { currentAcademyScope } from '@alq/database';
import {
  type PoolRunResultDto,
  type PurgeRunQuery,
  PurgeRunQuerySchema,
  type PurgeRunResultDto,
} from '@alq/shared';
import { Controller, HttpCode, HttpStatus, Inject, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { assertCronSecret } from '../../common/auth/cron-auth.js';
import { PoolJob, Public } from '../../common/auth/decorators.js';
import { AppException } from '../../common/errors/app.exception.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { AcademyJobs } from '../../infra/prisma/academy-jobs.service.js';
import { RetentionService } from './retention.service.js';

/**
 * B19 · retention job (Railway `cron-purge`, once a day at 04:10 Lima), same
 * `Authorization: Bearer <CRON_SECRET>` as the other `/cron/*` jobs. `?dryRun=1` only counts.
 */
@Controller('cron')
export class RetentionCronController {
  constructor(
    private readonly retention: RetentionService,
    private readonly jobs: AcademyJobs,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('purge')
  @Public()
  @PoolJob()
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'cron-jobs', limit: 30, windowSeconds: 900 })
  purge(
    @Req() req: Request,
    @Query({ schema: PurgeRunQuerySchema }) query: PurgeRunQuery,
  ): Promise<PurgeRunResultDto | PoolRunResultDto> {
    assertCronSecret(this.config, req.headers.authorization, 'cron/purge');
    if (query.dryRun && !currentAcademyScope()?.academyId) {
      // A count only makes sense academy by academy, and it must not mark the day as done.
      throw new AppException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', {
        detail: 'In a pool a dry run needs X-Academy.',
      });
    }
    return this.jobs.run('purge', () => this.retention.run(query.dryRun));
  }
}
