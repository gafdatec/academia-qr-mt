import { Module } from '@nestjs/common';
import { OnboardingController } from './onboarding.controller.js';
import { OnboardingService } from './onboarding.service.js';
import { OnboardingChecklist } from './onboarding-checklist.js';

/** B23 · in-app onboarding: guides, welcome and "Primeros pasos" of each user. */
@Module({
  controllers: [OnboardingController],
  providers: [OnboardingService, OnboardingChecklist],
})
export class OnboardingModule {}
