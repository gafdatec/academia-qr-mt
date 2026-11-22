import { LEGAL_PARAMS } from '@alq/shared';
import { Global, Module } from '@nestjs/common';
import { LEGAL_PARAMS_TOKEN } from './legal.tokens.js';
import { LegalDocumentsService } from './legal-documents.service.js';
import { PlanLimitService } from './plan-limit.service.js';
import { SubscriptionService } from './subscription.service.js';
import { SubscriptionNotices } from './subscription-notices.js';

/**
 * B17 core, global: the subscription state (used by the global SubscriptionGuard registered in
 * AuthCoreModule), the student limit (students, imports) and the plan notices (reminders cron).
 */
@Global()
@Module({
  providers: [
    { provide: LEGAL_PARAMS_TOKEN, useValue: LEGAL_PARAMS },
    LegalDocumentsService,
    SubscriptionService,
    PlanLimitService,
    SubscriptionNotices,
  ],
  exports: [LegalDocumentsService, SubscriptionService, PlanLimitService, SubscriptionNotices],
})
export class SubscriptionCoreModule {}
