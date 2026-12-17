import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { TrialAcademyWriter } from './trial-academy.writer.js';
import { TrialSignupsController } from './trial-signups.controller.js';
import { TrialSignupsService } from './trial-signups.service.js';

/** F41 · instant trial of a pool (docs/modules/f40-f41-pool-web.md). */
@Module({
  imports: [AuditModule, AuthModule],
  controllers: [TrialSignupsController],
  providers: [TrialSignupsService, TrialAcademyWriter],
  exports: [TrialSignupsService, TrialAcademyWriter],
})
export class TrialSignupsModule {}
