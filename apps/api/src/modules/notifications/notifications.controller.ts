import { currentAcademyScope } from '@alq/database';
import {
  type EmailDispatchResultDto,
  type EmailOutboxItemDto,
  type EmailOutboxListQuery,
  EmailOutboxListQuerySchema,
  type EmailStatsDto,
  type MaintenanceRunResultDto,
  type NotificationListQuery,
  NotificationListQuerySchema,
  type NotificationPageDto,
  type Page,
  type PoolRunResultDto,
  type RemindersRunResultDto,
  type UnreadCountDto,
} from '@alq/shared';
import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AccessContext } from '../../common/auth/access-context.js';
import { assertCronSecret } from '../../common/auth/cron-auth.js';
import { Ctx, Permission, PoolJob, Public, SelfService } from '../../common/auth/decorators.js';
import { requestMeta } from '../../common/auth/request-meta.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { MailDispatcher } from '../../infra/mail/mail-dispatcher.service.js';
import { AcademyJobs } from '../../infra/prisma/academy-jobs.service.js';
import { TrialSignupsService } from '../trial-signups/trial-signups.service.js';
import { EmailOutboxService } from './email-outbox.service.js';
import { MaintenanceService } from './maintenance.service.js';
import { NotificationsService } from './notifications.service.js';
import { RemindersService } from './reminders.service.js';

const uuid = () => new ParseUUIDPipe();

/** The caller's own in-app notifications (every role, also GENERAL_ADMIN: self-service). */
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @SelfService()
  list(
    @Ctx() ctx: AccessContext,
    @Query({ schema: NotificationListQuerySchema }) query: NotificationListQuery,
  ): Promise<NotificationPageDto> {
    return this.notifications.list(ctx, query);
  }

  @Get('unread-count')
  @SelfService()
  unreadCount(@Ctx() ctx: AccessContext): Promise<UnreadCountDto> {
    return this.notifications.unreadCount(ctx);
  }

  @Post('read-all')
  @SelfService()
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit({ name: 'notifications-read-all', limit: 60, windowSeconds: 900, by: 'user' })
  readAll(@Ctx() ctx: AccessContext): Promise<void> {
    return this.notifications.markAllRead(ctx);
  }

  @Post(':id/read')
  @SelfService()
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit({ name: 'notifications-read', limit: 600, windowSeconds: 900, by: 'user' })
  read(@Ctx() ctx: AccessContext, @Param('id', uuid()) id: string): Promise<void> {
    return this.notifications.markRead(ctx, id);
  }
}

/** Support view of the email outbox: SYSTEM_ADMIN only (`notifications.manage`). */
@Controller('email-outbox')
export class EmailOutboxController {
  constructor(private readonly outbox: EmailOutboxService) {}

  @Get()
  @Permission('notifications', 'manage')
  list(
    @Query({ schema: EmailOutboxListQuerySchema }) query: EmailOutboxListQuery,
  ): Promise<Page<EmailOutboxItemDto>> {
    return this.outbox.list(query);
  }

  @Get('stats')
  @Permission('notifications', 'manage')
  stats(): Promise<EmailStatsDto> {
    return this.outbox.stats();
  }

  @Post(':id/retry')
  @Permission('notifications', 'manage')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'email-retry', limit: 60, windowSeconds: 900, by: 'user' })
  retry(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ): Promise<EmailOutboxItemDto> {
    return this.outbox.retry(ctx, id, requestMeta(req));
  }
}

/**
 * B11 scheduled jobs (same `Authorization: Bearer <CRON_SECRET>` as `/cron/billing`):
 * `email` every minute (sweeper), `reminders` 08:00 Lima, `maintenance` once a day.
 * B41: in a pool, without `X-Academy`, each one runs for every academy (AcademyJobs).
 */
@Controller('cron')
export class NotificationsCronController {
  constructor(
    private readonly dispatcher: MailDispatcher,
    private readonly reminders: RemindersService,
    private readonly maintenance: MaintenanceService,
    private readonly jobs: AcademyJobs,
    private readonly trials: TrialSignupsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('email')
  @Public()
  @PoolJob()
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'cron-email', limit: 60, windowSeconds: 900 })
  email(@Req() req: Request): Promise<EmailDispatchResultDto> {
    assertCronSecret(this.config, req.headers.authorization, 'cron/email');
    return currentAcademyScope()?.academyId ? this.dispatcher.drain(10) : this.dispatcher.sweep();
  }

  @Post('reminders')
  @Public()
  @PoolJob()
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'cron-jobs', limit: 30, windowSeconds: 900 })
  runReminders(@Req() req: Request): Promise<RemindersRunResultDto | PoolRunResultDto> {
    assertCronSecret(this.config, req.headers.authorization, 'cron/reminders');
    return this.jobs.run('reminders', () => this.reminders.run());
  }

  @Post('maintenance')
  @Public()
  @PoolJob()
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'cron-jobs', limit: 30, windowSeconds: 900 })
  async runMaintenance(@Req() req: Request): Promise<MaintenanceRunResultDto | PoolRunResultDto> {
    assertCronSecret(this.config, req.headers.authorization, 'cron/maintenance');
    if (currentAcademyScope()?.academyId) return this.maintenance.run();
    // The plan catalog is the same for the whole pool: once per call, not per academy.
    await this.maintenance.refreshCatalog();
    // F41: signups nobody confirmed belong to no academy either.
    await this.trials.purgeExpired();
    return this.jobs.runPool('maintenance', () => this.maintenance.housekeeping());
  }
}
