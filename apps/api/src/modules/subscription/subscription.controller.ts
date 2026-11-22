import {
  type AcademyProfileDto,
  type AcademyProfileInput,
  AcademyProfileInputSchema,
  can,
  type LicenseActivateData,
  LicenseActivateSchema,
  type LicenseActivationResultDto,
  type SubscriptionDetailDto,
  type SubscriptionStatusDto,
} from '@alq/shared';
import { Body, Controller, Get, HttpCode, HttpStatus, Post, Put, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { AccessContext } from '../../common/auth/access-context.js';
import { AllowWhenSuspended, Ctx, Permission } from '../../common/auth/decorators.js';
import { requestMeta } from '../../common/auth/request-meta.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { AcademyProfileService } from './academy-profile.service.js';
import { LicenseActivationService } from './license-activation.service.js';
import { SubscriptionService } from './subscription.service.js';
import { SubscriptionDetailService } from './subscription-detail.service.js';

/** B17 "Mi plan" (open while suspended): status, details and license activation. */
@Controller('subscription')
@AllowWhenSuspended()
export class SubscriptionController {
  constructor(
    private readonly subscription: SubscriptionService,
    private readonly details: SubscriptionDetailService,
    private readonly activation: LicenseActivationService,
  ) {}

  @Get('status')
  @Permission('subscription', 'read')
  status(): Promise<SubscriptionStatusDto> {
    return this.subscription.status();
  }

  @Get()
  @Permission('academy', 'read')
  detail(): Promise<SubscriptionDetailDto> {
    return this.details.detail();
  }

  @Post('license')
  @Permission('subscription', 'write')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'license', limit: 10, windowSeconds: 900, by: 'user' })
  activate(
    @Ctx() ctx: AccessContext,
    @Body({ schema: LicenseActivateSchema }) body: LicenseActivateData,
    @Req() req: Request,
  ): Promise<LicenseActivationResultDto> {
    return this.activation.activate(ctx, body, requestMeta(req));
  }
}

/** "Datos de facturación y contrato" of the academy (decisions 37–38). */
@Controller('academy-profile')
@AllowWhenSuspended()
export class AcademyProfileController {
  constructor(private readonly profiles: AcademyProfileService) {}

  /** Document numbers masked for the read-only GENERAL_ADMIN (audit F22-A, A1). */
  @Get()
  @Permission('academy', 'read')
  get(@Ctx() ctx: AccessContext): Promise<{ profile: AcademyProfileDto | null }> {
    return this.profiles.get(can(ctx.role, 'academy', 'write'));
  }

  @Put()
  @Permission('academy', 'write')
  @RateLimit({ name: 'academy-profile', limit: 30, windowSeconds: 900, by: 'user' })
  put(
    @Ctx() ctx: AccessContext,
    @Body({ schema: AcademyProfileInputSchema }) body: AcademyProfileInput,
    @Req() req: Request,
  ): Promise<{ profile: AcademyProfileDto }> {
    return this.profiles.put(ctx, body, requestMeta(req));
  }
}
