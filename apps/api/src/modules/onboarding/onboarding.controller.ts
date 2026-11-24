import {
  type OnboardingStateDto,
  type OnboardingTourKey,
  OnboardingTourParamSchema,
  type OnboardingTourStateDto,
  type OnboardingTourUpdateInput,
  OnboardingTourUpdateSchema,
} from '@alq/shared';
import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import { Ctx, SelfService } from '../../common/auth/decorators.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { OnboardingService } from './onboarding.service.js';

/**
 * B23 · in-app onboarding of the signed-in user (guides, welcome, "Primeros pasos").
 * Self-service: every role (also the read-only GENERAL_ADMIN and the families) reads and
 * writes only its own progress; the role decides which guides exist (`@alq/shared`).
 */
@Controller('onboarding')
export class OnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  @Get('me')
  @SelfService()
  me(@Ctx() ctx: AccessContext): Promise<OnboardingStateDto> {
    return this.onboarding.state(ctx);
  }

  @Put('tours/:key')
  @SelfService()
  @RateLimit({ name: 'onboarding-write', limit: 120, windowSeconds: 900, by: 'user' })
  save(
    @Ctx() ctx: AccessContext,
    @Param('key', { schema: OnboardingTourParamSchema }) key: OnboardingTourKey,
    @Body({ schema: OnboardingTourUpdateSchema }) body: OnboardingTourUpdateInput,
  ): Promise<OnboardingTourStateDto> {
    return this.onboarding.save(ctx, key, body);
  }

  @Post('reset')
  @SelfService()
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'onboarding-write', limit: 120, windowSeconds: 900, by: 'user' })
  reset(@Ctx() ctx: AccessContext): Promise<OnboardingStateDto> {
    return this.onboarding.reset(ctx);
  }

  @Post('dismiss-all')
  @SelfService()
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'onboarding-write', limit: 120, windowSeconds: 900, by: 'user' })
  dismissAll(@Ctx() ctx: AccessContext): Promise<OnboardingStateDto> {
    return this.onboarding.dismissAll(ctx);
  }
}
