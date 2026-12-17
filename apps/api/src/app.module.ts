import { Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { AuthCoreModule } from './common/auth/auth-core.module.js';
import { ProblemDetailsFilter } from './common/errors/problem-details.filter.js';
import { createValidationPipe } from './common/errors/validation.pipe.js';
import { ClockModule } from './infra/clock/clock.js';
import { ConfigModule } from './infra/config/config.module.js';
import { LoggerModule } from './infra/logger/logger.module.js';
import { MailModule } from './infra/mail/mail.module.js';
import { PrismaModule } from './infra/prisma/prisma.module.js';
import { RedisModule } from './infra/redis/redis.module.js';
import { StorageModule } from './infra/storage/storage.module.js';
import { AcademyBrandModule } from './modules/academy-brand/academy-brand.module.js';
import { AttendanceModule } from './modules/attendance/attendance.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { BillingModule } from './modules/billing/billing.module.js';
import { ClassCancellationsModule } from './modules/class-cancellations/class-cancellations.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { DevicesModule } from './modules/devices/devices.module.js';
import { EnrollmentsModule } from './modules/enrollments/enrollments.module.js';
import { FeePlansModule } from './modules/fee-plans/fee-plans.module.js';
import { GroupsModule } from './modules/groups/groups.module.js';
import { GuardiansModule } from './modules/guardians/guardians.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { ImportsModule } from './modules/imports/imports.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { OfflineSyncModule } from './modules/offline-sync/offline.module.js';
import { OnboardingModule } from './modules/onboarding/onboarding.module.js';
import { ProvisioningModule } from './modules/provisioning/provisioning.module.js';
import { QrModule } from './modules/qr/qr.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { RetentionModule } from './modules/retention/retention.module.js';
import { SearchModule } from './modules/search/search.module.js';
import { SitesModule } from './modules/sites/sites.module.js';
import { StudentsModule } from './modules/students/students.module.js';
import { SubscriptionModule } from './modules/subscription/subscription.module.js';
import { SubscriptionCoreModule } from './modules/subscription/subscription-core.module.js';
import { TrialSignupsModule } from './modules/trial-signups/trial-signups.module.js';
import { UniformsModule } from './modules/uniforms/uniforms.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { WhatsappRemindersModule } from './modules/whatsapp-reminders/whatsapp-reminders.module.js';

@Module({
  imports: [
    ConfigModule,
    ClockModule,
    LoggerModule,
    PrismaModule,
    RedisModule,
    StorageModule,
    MailModule,
    SubscriptionCoreModule,
    AuthCoreModule,
    AcademyBrandModule,
    AttendanceModule,
    AuditModule,
    AuthModule,
    BillingModule,
    ClassCancellationsModule,
    DashboardModule,
    DevicesModule,
    EnrollmentsModule,
    FeePlansModule,
    GroupsModule,
    GuardiansModule,
    HealthModule,
    NotificationsModule,
    OfflineSyncModule,
    OnboardingModule,
    ProvisioningModule,
    QrModule,
    ReportsModule,
    RetentionModule,
    SearchModule,
    SitesModule,
    StudentsModule,
    SubscriptionModule,
    TrialSignupsModule,
    UniformsModule,
    WhatsappRemindersModule,
    ImportsModule,
    UsersModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: ProblemDetailsFilter },
    { provide: APP_PIPE, useFactory: createValidationPipe },
  ],
})
export class AppModule {}
