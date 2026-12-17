import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { StudentsModule } from '../students/students.module.js';
import { SubscriptionModule } from '../subscription/subscription.module.js';
import { TrialSignupsModule } from '../trial-signups/trial-signups.module.js';
import { EmailOutboxService } from './email-outbox.service.js';
import { MaintenanceService } from './maintenance.service.js';
import {
  EmailOutboxController,
  NotificationsController,
  NotificationsCronController,
} from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { RemindersService } from './reminders.service.js';

/** B11 · in-app notifications, fee reminders, email outbox support and housekeeping jobs. */
@Module({
  imports: [AuditModule, StudentsModule, SubscriptionModule, TrialSignupsModule],
  controllers: [NotificationsController, EmailOutboxController, NotificationsCronController],
  providers: [NotificationsService, RemindersService, MaintenanceService, EmailOutboxService],
})
export class NotificationsModule {}
