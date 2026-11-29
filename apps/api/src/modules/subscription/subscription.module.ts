import { Module } from '@nestjs/common';
import { AcademyProfileService } from './academy-profile.service.js';
import { LegalController } from './legal.controller.js';
import { LegalService } from './legal.service.js';
import { LegalAcceptancesWriter } from './legal-acceptances.writer.js';
import { LicenseActivationService } from './license-activation.service.js';
import {
  fetchLicenseDelivery,
  LICENSE_DELIVERY_FETCHER,
  LicenseDeliveryService,
} from './license-delivery.service.js';
import { AcademyProfileController, SubscriptionController } from './subscription.controller.js';
import { SubscriptionDetailService } from './subscription-detail.service.js';

/**
 * B17 · plans and subscription (decisions 33–38): "Mi plan" endpoints, license activation (UI
 * and LICENSE_TOKEN at boot), academy legal profile and legal documents. B32: automatic delivery of
 * the license sealed by the Panel Acadexy (used by the daily maintenance job). The state, the guard
 * and the student limit live in the global SubscriptionCoreModule.
 */
@Module({
  controllers: [SubscriptionController, AcademyProfileController, LegalController],
  providers: [
    AcademyProfileService,
    LegalAcceptancesWriter,
    LegalService,
    LicenseActivationService,
    { provide: LICENSE_DELIVERY_FETCHER, useValue: fetchLicenseDelivery },
    LicenseDeliveryService,
    SubscriptionDetailService,
  ],
  exports: [LicenseDeliveryService],
})
export class SubscriptionModule {}
