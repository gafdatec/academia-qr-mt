import {
  type OfflineRosterDto,
  type OfflineRosterQuery,
  OfflineRosterQuerySchema,
  type OfflineSyncData,
  type OfflineSyncResultDto,
  OfflineSyncSchema,
} from '@alq/shared';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AccessContext } from '../../common/auth/access-context.js';
import { Ctx, Permission, RequireSite } from '../../common/auth/decorators.js';
import { requestMeta } from '../../common/auth/request-meta.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { RosterService } from './roster.service.js';
import { OfflineSyncService } from './sync.service.js';

/**
 * Offline scanner (B9): only the roles that take attendance (`attendance.write`), on the
 * active site, from one of their own registered and non-revoked devices.
 */
@Controller('offline')
export class OfflineController {
  constructor(
    private readonly rosters: RosterService,
    private readonly syncs: OfflineSyncService,
  ) {}

  /** Full roster, or a delta with `since` = previous `cursor`. Personal data → no-store. */
  @Get('roster')
  @Permission('attendance', 'write')
  @RequireSite()
  @Header('Cache-Control', 'no-store')
  @RateLimit({ name: 'offline-roster', limit: 120, windowSeconds: 900, by: 'user' })
  roster(
    @Ctx() ctx: AccessContext,
    @Query({ schema: OfflineRosterQuerySchema }) query: OfflineRosterQuery,
  ): Promise<OfflineRosterDto> {
    return this.rosters.roster(ctx, query);
  }

  /** Batch of up to 100 queued commands. 200 with one result per command. */
  @Post('sync')
  @Permission('attendance', 'write')
  @RequireSite()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @RateLimit({ name: 'offline-sync', limit: 60, windowSeconds: 900, by: 'user' })
  sync(
    @Ctx() ctx: AccessContext,
    @Body({ schema: OfflineSyncSchema }) body: OfflineSyncData,
    @Req() req: Request,
  ): Promise<OfflineSyncResultDto> {
    return this.syncs.sync(ctx, body, requestMeta(req));
  }
}
