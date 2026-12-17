import {
  type TrialConfirmData,
  type TrialConfirmDto,
  TrialConfirmSchema,
  type TrialSignupData,
  type TrialSignupDto,
  TrialSignupSchema,
} from '@alq/shared';
import { Body, Controller, HttpCode, HttpStatus, Inject, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { assertBearer } from '../../common/auth/cron-auth.js';
import { Public, WithoutAcademy } from '../../common/auth/decorators.js';
import { requestMeta } from '../../common/auth/request-meta.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { TrialSignupsService } from './trial-signups.service.js';

/**
 * F41 · trials opened from the sales site. Called only by its server (Bearer TRIAL_SIGNUP_TOKEN,
 * after Turnstile), through the `app` subdomain of the pool; there is no academy yet. The
 * limits per visitor live in the service; this one only stops a runaway caller.
 */
@Controller('trial-signups')
@Public()
@WithoutAcademy()
@RateLimit({ name: 'trial-signups', limit: 600, windowSeconds: 900 })
export class TrialSignupsController {
  constructor(
    private readonly signups: TrialSignupsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  open(
    @Req() req: Request,
    @Body({ schema: TrialSignupSchema }) body: TrialSignupData,
  ): Promise<TrialSignupDto> {
    this.authorize(req);
    return this.signups.open(body);
  }

  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  confirm(
    @Req() req: Request,
    @Body({ schema: TrialConfirmSchema }) body: TrialConfirmData,
  ): Promise<TrialConfirmDto> {
    this.authorize(req);
    return this.signups.confirm(body, {
      ip: body.visitorIp ?? null,
      userAgent: requestMeta(req).userAgent,
    });
  }

  private authorize(req: Request): void {
    assertBearer(this.config.TRIAL_SIGNUP_TOKEN, req.headers.authorization, 'Trial signups');
  }
}
