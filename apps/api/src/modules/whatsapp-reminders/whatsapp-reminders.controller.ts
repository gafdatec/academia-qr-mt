import {
  type DebtorListQuery,
  DebtorListQuerySchema,
  type DebtorPageDto,
  type WhatsappPreviewQuery,
  WhatsappPreviewQuerySchema,
  type WhatsappReminderPreviewDto,
  type WhatsappReminderRecordInput,
  WhatsappReminderRecordSchema,
  type WhatsappReminderResultDto,
  type WhatsappSettingsDto,
  type WhatsappSettingsInput,
  WhatsappSettingsInputSchema,
} from '@alq/shared';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AccessContext } from '../../common/auth/access-context.js';
import { Ctx, Permission } from '../../common/auth/decorators.js';
import { requestMeta } from '../../common/auth/request-meta.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { DebtorsService } from './debtors.service.js';
import { WhatsappRemindersService } from './whatsapp-reminders.service.js';
import { WhatsappSettingsService } from './whatsapp-settings.service.js';

const uuid = () => new ParseUUIDPipe();

/**
 * B37 (decision 75) · debt reminders by WhatsApp (`wa.me`, module M4 phase 1). Reading and
 * opening reminders use `billing.remind` (the three admin roles: recording a reminder is,
 * like the email one, a write the GENERAL_ADMIN may do); the template is the SYSTEM_ADMIN's
 * (`academy.write`).
 */
@Controller()
export class WhatsappRemindersController {
  constructor(
    private readonly reminders: WhatsappRemindersService,
    private readonly settings: WhatsappSettingsService,
    private readonly debtors: DebtorsService,
  ) {}

  @Get('whatsapp-reminders/settings')
  @Permission('billing', 'remind')
  getSettings(): Promise<WhatsappSettingsDto> {
    return this.settings.get();
  }

  @Put('whatsapp-reminders/settings')
  @Permission('academy', 'write')
  @RateLimit({ name: 'whatsapp-settings', limit: 30, windowSeconds: 900, by: 'user' })
  saveSettings(
    @Ctx() ctx: AccessContext,
    @Body({ schema: WhatsappSettingsInputSchema }) body: WhatsappSettingsInput,
    @Req() req: Request,
  ): Promise<WhatsappSettingsDto> {
    return this.settings.save(ctx, body, requestMeta(req));
  }

  @Get('debtors')
  @Permission('billing', 'remind')
  @RateLimit({ name: 'debtors', limit: 300, windowSeconds: 900, by: 'user' })
  listDebtors(
    @Ctx() ctx: AccessContext,
    @Query({ schema: DebtorListQuerySchema }) query: DebtorListQuery,
  ): Promise<DebtorPageDto> {
    return this.debtors.list(ctx, query);
  }

  @Get('students/:id/whatsapp-reminder')
  @Permission('billing', 'remind')
  @RateLimit({ name: 'whatsapp-preview', limit: 300, windowSeconds: 900, by: 'user' })
  preview(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Query({ schema: WhatsappPreviewQuerySchema }) query: WhatsappPreviewQuery,
  ): Promise<WhatsappReminderPreviewDto> {
    return this.reminders.preview(ctx, id, query.guardianId);
  }

  @Post('students/:id/whatsapp-reminder')
  @Permission('billing', 'remind')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'whatsapp-reminder', limit: 120, windowSeconds: 900, by: 'user' })
  record(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: WhatsappReminderRecordSchema }) body: WhatsappReminderRecordInput,
    @Req() req: Request,
  ): Promise<WhatsappReminderResultDto> {
    return this.reminders.record(ctx, id, body, requestMeta(req));
  }
}
