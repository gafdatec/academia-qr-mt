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
import { Ctx, Permission, Public, SelfService } from '../../common/auth/decorators.js';
import { requestMeta } from '../../common/auth/request-meta.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { MailDispatcher } from '../../infra/mail/mail-dispatcher.service.js';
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
 */
@Controller('cron')
export class NotificationsCronController {
  constructor(
    private readonly dispatcher: MailDispatcher,
    private readonly reminders: RemindersService,
    private readonly maintenance: MaintenanceService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('email')
  @Public()
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'cron-email', limit: 60, windowSeconds: 900 })
  email(@Req() req: Request): Promise<EmailDispatchResultDto> {
    assertCronSecret(this.config, req.headers.authorization, 'cron/email');
    return this.dispatcher.drain(10);
  }

  @Post('reminders')
  @Public()
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'cron-jobs', limit: 30, windowSeconds: 900 })
  runReminders(@Req() req: Request): Promise<RemindersRunResultDto> {
    assertCronSecret(this.config, req.headers.authorization, 'cron/reminders');
    return this.reminders.run();
  }

  @Post('maintenance')
  @Public()
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'cron-jobs', limit: 30, windowSeconds: 900 })
  runMaintenance(@Req() req: Request): Promise<MaintenanceRunResultDto> {
    assertCronSecret(this.config, req.headers.authorization, 'cron/maintenance');
    return this.maintenance.run();
  }
}
