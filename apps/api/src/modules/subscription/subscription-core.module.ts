import { LEGAL_PARAMS, LEGAL_VERSIONS } from '@alq/shared';
import { Global, Module } from '@nestjs/common';
import { LEGAL_CATALOG_TOKEN, LEGAL_PARAMS_TOKEN } from './legal.tokens.js';
import { LegalDocumentsService } from './legal-documents.service.js';
import { LegalNotices } from './legal-notices.service.js';
import { PlanLimitService } from './plan-limit.service.js';
import { SubscriptionService } from './subscription.service.js';
import { SubscriptionNotices } from './subscription-notices.js';

/**
 * B17 core, global: the subscription state (used by the global SubscriptionGuard registered in
 * AuthCoreModule), the student limit (students, imports) and the plan notices (reminders cron).
 * B18: the versions of the legal documents and the privacy-policy notice (reminders cron).
 */
@Global()
@Module({
  providers: [
    { provide: LEGAL_PARAMS_TOKEN, useValue: LEGAL_PARAMS },
    { provide: LEGAL_CATALOG_TOKEN, useValue: LEGAL_VERSIONS },
    LegalDocumentsService,
    LegalNotices,
    SubscriptionService,
    PlanLimitService,
    SubscriptionNotices,
  ],
  exports: [
    LegalDocumentsService,
    LegalNotices,
    SubscriptionService,
    PlanLimitService,
    SubscriptionNotices,
  ],
})
export class SubscriptionCoreModule {}
