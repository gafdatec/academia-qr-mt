import { Module } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module.js';
import {
  ChargesController,
  CronController,
  DebtRemindersController,
  PaymentsController,
  StudentAccountController,
} from './billing.controller.js';
import { BillingCronService } from './billing-cron.service.js';
import { BillingQueryService } from './billing-query.service.js';
import { ChargesService } from './charges.service.js';
import { DebtRemindersService } from './debt-reminders.service.js';
import { InstallmentsService } from './installments.service.js';
import { PaymentsService } from './payments.service.js';
import { StudentAccountService } from './student-account.service.js';

/** B10 · charges, payments, student account and the billing cron (ARQUITECTURA §7.3). */
@Module({
  imports: [AttendanceModule],
  controllers: [
    ChargesController,
    PaymentsController,
    StudentAccountController,
    DebtRemindersController,
    CronController,
  ],
  providers: [
    ChargesService,
    DebtRemindersService,
    InstallmentsService,
    PaymentsService,
    BillingQueryService,
    StudentAccountService,
    BillingCronService,
  ],
  exports: [PaymentsService],
})
export class BillingModule {}
