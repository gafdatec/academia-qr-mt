import {
  type AccountCreatedResponse,
  type AccountStatusData,
  AccountStatusSchema,
  type GuardianDto,
  type GuardianListQuery,
  GuardianListQuerySchema,
  type GuardianLookupQuery,
  GuardianLookupQuerySchema,
  type GuardianLookupResponse,
  type GuardianSelfUpdateData,
  GuardianSelfUpdateSchema,
  type GuardianUpdateData,
  GuardianUpdateSchema,
  type Page,
  type PersonAccountDto,
  type TemporaryPasswordResponse,
} from '@alq/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AccessContext } from '../../common/auth/access-context.js';
import { Ctx, Permission } from '../../common/auth/decorators.js';
import { requestMeta } from '../../common/auth/request-meta.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { FamilyAccountsService } from '../people/family-accounts.service.js';
import { assertStaffCaller } from '../people/people-scope.js';
import { GuardianProfileService } from './guardian-profile.service.js';
import { GuardiansService } from './guardians.service.js';

const uuid = () => new ParseUUIDPipe();

/**
 * Guardians. Staff-only writes (`/guardians/:id` and accounts) declare `guardians.manage` and
 * `lookup` declares `search.read`, so the guard refuses families; guardians edit themselves via `/guardians/me`
 * (`read`/`write`). The services keep `assertStaffCaller` as defense in depth.
 * Static routes are declared before `:id`.
 */
@Controller('guardians')
export class GuardiansController {
  constructor(
    private readonly guardians: GuardiansService,
    private readonly profiles: GuardianProfileService,
    private readonly accounts: FamilyAccountsService,
  ) {}

  @Get()
  @Permission('guardians', 'read')
  list(
    @Ctx() ctx: AccessContext,
    @Query({ schema: GuardianListQuerySchema }) query: GuardianListQuery,
  ): Promise<Page<GuardianDto>> {
    return this.guardians.list(ctx, query);
  }

  @Get('me')
  @Permission('guardians', 'read')
  me(@Ctx() ctx: AccessContext): Promise<GuardianDto> {
    return this.guardians.me(ctx);
  }

  @Patch('me')
  @Permission('guardians', 'write')
  updateMe(
    @Ctx() ctx: AccessContext,
    @Body({ schema: GuardianSelfUpdateSchema }) body: GuardianSelfUpdateData,
    @Req() req: Request,
  ): Promise<GuardianDto> {
    return this.profiles.updateSelf(ctx, body, requestMeta(req));
  }

  @Get('lookup')
  // A search by document: every staff role (GENERAL_ADMIN included), never families.
  @Permission('search', 'read')
  @RateLimit({ name: 'guardian-lookup', limit: 60, windowSeconds: 900, by: 'user' })
  lookup(
    @Ctx() ctx: AccessContext,
    @Query({ schema: GuardianLookupQuerySchema }) query: GuardianLookupQuery,
  ): Promise<GuardianLookupResponse> {
    return this.guardians.lookup(ctx, query);
  }

  @Get(':id')
  @Permission('guardians', 'read')
  get(@Ctx() ctx: AccessContext, @Param('id', uuid()) id: string): Promise<GuardianDto> {
    return this.guardians.findOne(ctx, id);
  }

  @Patch(':id')
  @Permission('guardians', 'manage')
  update(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: GuardianUpdateSchema }) body: GuardianUpdateData,
    @Req() req: Request,
  ): Promise<GuardianDto> {
    return this.profiles.update(ctx, id, body, requestMeta(req));
  }

  @Delete(':id')
  @Permission('guardians', 'manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.guardians.remove(ctx, id, requestMeta(req));
  }

  @Post(':id/restore')
  @Permission('guardians', 'manage')
  @HttpCode(HttpStatus.OK)
  restore(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ): Promise<GuardianDto> {
    return this.guardians.restore(ctx, id, requestMeta(req));
  }

  @Post(':id/account')
  @Permission('guardians', 'manage')
  @HttpCode(HttpStatus.CREATED)
  @Header('Cache-Control', 'no-store')
  createAccount(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ): Promise<AccountCreatedResponse> {
    assertStaffCaller(ctx);
    return this.accounts.create(ctx, 'guardian', id, requestMeta(req));
  }

  @Post(':id/account/reset-password')
  @Permission('guardians', 'manage')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @RateLimit({ name: 'family-password-reset', limit: 10, windowSeconds: 900, by: 'user' })
  resetPassword(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ): Promise<TemporaryPasswordResponse> {
    assertStaffCaller(ctx);
    return this.accounts.resetPassword(ctx, 'guardian', id, requestMeta(req));
  }

  @Patch(':id/account')
  @Permission('guardians', 'manage')
  setAccountStatus(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: AccountStatusSchema }) body: AccountStatusData,
    @Req() req: Request,
  ): Promise<PersonAccountDto> {
    assertStaffCaller(ctx);
    return this.accounts.setStatus(ctx, 'guardian', id, body, requestMeta(req));
  }
}
