import {
  type BillingRunResultDto,
  type ChargeDto,
  type ChargeListQuery,
  ChargeListQuerySchema,
  type ChargeWaiveData,
  ChargeWaiveSchema,
  type DebtReminderBulkResultDto,
  type DebtReminderPreviewDto,
  type DebtReminderResultDto,
  type InstallmentPlanData,
  InstallmentPlanSchema,
  type ManualChargeCreateData,
  ManualChargeCreateSchema,
  type Page,
  type PaymentCreateData,
  PaymentCreateSchema,
  type PaymentDto,
  type PaymentListQuery,
  PaymentListQuerySchema,
  type PaymentResultDto,
  type PaymentVoidData,
  PaymentVoidSchema,
  type PoolRunResultDto,
  type StudentAccountDto,
} from '@alq/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { AccessContext } from '../../common/auth/access-context.js';
import { assertCronSecret } from '../../common/auth/cron-auth.js';
import { Ctx, Permission, PoolJob, Public, RequireSite } from '../../common/auth/decorators.js';
import { requestMeta } from '../../common/auth/request-meta.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { AcademyJobs } from '../../infra/prisma/academy-jobs.service.js';
import { BillingCronService } from './billing-cron.service.js';
import { BillingQueryService } from './billing-query.service.js';
import { ChargesService } from './charges.service.js';
import { DebtRemindersService } from './debt-reminders.service.js';
import { InstallmentsService } from './installments.service.js';
import { PaymentsService } from './payments.service.js';
import { StudentAccountService } from './student-account.service.js';

const uuid = () => new ParseUUIDPipe();

/** Charges: staff in site scope (families read them through /students/:id/billing). */
@Controller('charges')
export class ChargesController {
  constructor(
    private readonly charges: ChargesService,
    private readonly queries: BillingQueryService,
    private readonly installments: InstallmentsService,
  ) {}

  @Get()
  @Permission('billing', 'read')
  list(
    @Ctx() ctx: AccessContext,
    @Query({ schema: ChargeListQuerySchema }) query: ChargeListQuery,
  ): Promise<Page<ChargeDto>> {
    return this.queries.listCharges(ctx, query);
  }

  @Get(':id')
  @Permission('billing', 'read')
  get(@Ctx() ctx: AccessContext, @Param('id', uuid()) id: string): Promise<ChargeDto> {
    return this.queries.getCharge(ctx, id);
  }

  /** Manual charge (matrícula, uniforme, torneo, otro). */
  @Post()
  @Permission('billing', 'write')
  @HttpCode(HttpStatus.CREATED)
  @RateLimit({ name: 'charge-create', limit: 120, windowSeconds: 900, by: 'user' })
  create(
    @Ctx() ctx: AccessContext,
    @Body({ schema: ManualChargeCreateSchema }) body: ManualChargeCreateData,
    @Req() req: Request,
  ): Promise<ChargeDto> {
    return this.charges.create(ctx, body, requestMeta(req));
  }

  /** B13: payment plan (pago a cuenta) of an open charge: 2-6 parts with amount and date. */
  @Put(':id/installments')
  @Permission('billing', 'write')
  @RateLimit({ name: 'charge-plan', limit: 120, windowSeconds: 900, by: 'user' })
  setInstallments(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: InstallmentPlanSchema }) body: InstallmentPlanData,
    @Req() req: Request,
  ): Promise<ChargeDto> {
    return this.installments.set(ctx, id, body, requestMeta(req));
  }

  @Delete(':id/installments')
  @Permission('billing', 'write')
  @RateLimit({ name: 'charge-plan', limit: 120, windowSeconds: 900, by: 'user' })
  clearInstallments(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ): Promise<ChargeDto> {
    return this.installments.clear(ctx, id, requestMeta(req));
  }

  @Post(':id/waive')
  @Permission('billing', 'write')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'charge-waive', limit: 60, windowSeconds: 900, by: 'user' })
  waive(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: ChargeWaiveSchema }) body: ChargeWaiveData,
    @Req() req: Request,
  ): Promise<ChargeDto> {
    return this.charges.waive(ctx, id, body, requestMeta(req));
  }
}

/** Payments: staff in site scope. 201 for a new payment, 200 for a clientRef replay. */
@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly queries: BillingQueryService,
  ) {}

  @Post()
  @Permission('billing', 'write')
  @RateLimit({ name: 'payment-create', limit: 300, windowSeconds: 900, by: 'user' })
  async create(
    @Ctx() ctx: AccessContext,
    @Body({ schema: PaymentCreateSchema }) body: PaymentCreateData,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PaymentResultDto> {
    const out = await this.payments.create(ctx, body, requestMeta(req));
    res.status(out.replayed ? HttpStatus.OK : HttpStatus.CREATED);
    return out;
  }

  @Get()
  @Permission('billing', 'read')
  list(
    @Ctx() ctx: AccessContext,
    @Query({ schema: PaymentListQuerySchema }) query: PaymentListQuery,
  ): Promise<Page<PaymentDto>> {
    return this.queries.listPayments(ctx, query);
  }

  @Get(':id')
  @Permission('billing', 'read')
  get(@Ctx() ctx: AccessContext, @Param('id', uuid()) id: string): Promise<PaymentDto> {
    return this.queries.getPayment(ctx, id);
  }

  @Post(':id/void')
  @Permission('billing', 'write')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'payment-void', limit: 60, windowSeconds: 900, by: 'user' })
  void(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: PaymentVoidSchema }) body: PaymentVoidData,
    @Req() req: Request,
  ): Promise<PaymentResultDto> {
    return this.payments.void(ctx, id, body, requestMeta(req));
  }
}

/** `GET /students/:id/billing`: staff in scope and the student's guardians. */
@Controller('students/:id')
export class StudentAccountController {
  constructor(private readonly accounts: StudentAccountService) {}

  @Get('billing')
  @Permission('billing', 'read')
  account(@Ctx() ctx: AccessContext, @Param('id', uuid()) id: string): Promise<StudentAccountDto> {
    return this.accounts.get(ctx, id);
  }
}

/**
 * B13 · debt reminders by email, sent by hand. `billing.remind` is granted to the three admin
 * roles: it is the only write a GENERAL_ADMIN may do (ReadOnlyGuard exception, audited).
 */
@Controller()
export class DebtRemindersController {
  constructor(private readonly reminders: DebtRemindersService) {}

  @Post('students/:id/debt-reminder')
  @Permission('billing', 'remind')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'debt-reminder', limit: 120, windowSeconds: 900, by: 'user' })
  one(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ): Promise<DebtReminderResultDto> {
    return this.reminders.sendOne(ctx, id, requestMeta(req));
  }

  @Get('debt-reminders/preview')
  @Permission('billing', 'remind')
  @RequireSite()
  preview(@Ctx() ctx: AccessContext): Promise<DebtReminderPreviewDto> {
    return this.reminders.preview(ctx);
  }

  @Post('debt-reminders')
  @Permission('billing', 'remind')
  @RequireSite()
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'debt-reminder-bulk', limit: 5, windowSeconds: 900, by: 'user' })
  all(@Ctx() ctx: AccessContext, @Req() req: Request): Promise<DebtReminderBulkResultDto> {
    return this.reminders.sendAll(ctx, requestMeta(req));
  }
}

/**
 * Billing run (00:05 Lima), called by the scheduler (Railway cron service) with
 * `Authorization: Bearer <CRON_SECRET>`. The B11 jobs (email, reminders, maintenance) live in
 * the notifications module under the same `/cron` prefix.
 */
@Controller('cron')
export class CronController {
  constructor(
    private readonly billing: BillingCronService,
    private readonly jobs: AcademyJobs,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('billing')
  @Public()
  @PoolJob()
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'cron', limit: 30, windowSeconds: 900 })
  run(@Req() req: Request): Promise<BillingRunResultDto | PoolRunResultDto> {
    assertCronSecret(this.config, req.headers.authorization, 'cron/billing');
    return this.jobs.run('billing', () => this.billing.run());
  }
}
