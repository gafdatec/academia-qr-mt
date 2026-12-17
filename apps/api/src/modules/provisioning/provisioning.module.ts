import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { TrialSignupsModule } from '../trial-signups/trial-signups.module.js';
import { ProvisioningController } from './provisioning.controller.js';
import { ProvisioningGuard } from './provisioning.guard.js';
import { ProvisioningService } from './provisioning.service.js';
import { ProvisioningStore } from './provisioning.store.js';

/** PB14 · the Panel Acadexy manages the academies of a pool (docs/modules/pb14-provisioning.md). */
@Module({
  imports: [AuditModule, TrialSignupsModule],
  controllers: [ProvisioningController],
  providers: [ProvisioningService, ProvisioningStore, ProvisioningGuard],
})
export class ProvisioningModule {}
