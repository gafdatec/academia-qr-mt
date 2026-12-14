import { Module } from '@nestjs/common';
import { DebtorsService } from './debtors.service.js';
import { WhatsappRemindersController } from './whatsapp-reminders.controller.js';
import { WhatsappRemindersService } from './whatsapp-reminders.service.js';
import { WhatsappSettingsService } from './whatsapp-settings.service.js';

/** B37 · debt reminders by WhatsApp (`wa.me`), template and debtors list. */
@Module({
  controllers: [WhatsappRemindersController],
  providers: [WhatsappRemindersService, WhatsappSettingsService, DebtorsService],
})
export class WhatsappRemindersModule {}
