import {
  type AccountCreatedResponse,
  type AccountStatusData,
  AccountStatusSchema,
  type PersonAccountDto,
  type PhotoUrlResponse,
  type StudentDto,
  type StudentGuardianData,
  StudentGuardianInputSchema,
  type StudentGuardianUpdateData,
  StudentGuardianUpdateSchema,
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
  Put,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AccessContext } from '../../common/auth/access-context.js';
import { Ctx, Permission } from '../../common/auth/decorators.js';
import { requestMeta } from '../../common/auth/request-meta.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { FamilyAccountsService } from '../people/family-accounts.service.js';
import { StudentGuardiansService } from './student-guardians.service.js';
import { StudentPhotoService } from './student-photo.service.js';

const uuid = () => new ParseUUIDPipe();

/** Guardian links, photo and portal account of a student. Same scope rules as the CRUD. */
@Controller('students/:id')
export class StudentLinksController {
  constructor(
    private readonly links: StudentGuardiansService,
    private readonly photos: StudentPhotoService,
    private readonly accounts: FamilyAccountsService,
  ) {}

  @Post('guardians')
  @Permission('students', 'write')
  @RateLimit({ name: 'guardian-link', limit: 60, windowSeconds: 900, by: 'user' })
  @HttpCode(HttpStatus.CREATED)
  link(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: StudentGuardianInputSchema }) body: StudentGuardianData,
    @Req() req: Request,
  ): Promise<StudentDto> {
    return this.links.link(ctx, id, body, requestMeta(req));
  }

  @Patch('guardians/:guardianId')
  @Permission('students', 'write')
  updateLink(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Param('guardianId', uuid()) guardianId: string,
    @Body({ schema: StudentGuardianUpdateSchema }) body: StudentGuardianUpdateData,
    @Req() req: Request,
  ): Promise<StudentDto> {
    return this.links.updateLink(ctx, id, guardianId, body, requestMeta(req));
  }

  @Delete('guardians/:guardianId')
  @Permission('students', 'write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async unlink(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Param('guardianId', uuid()) guardianId: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.links.unlink(ctx, id, guardianId, requestMeta(req));
  }

  /** Raw image bytes (image/jpeg, image/png or image/webp, ≤ 1 MB). */
  @Put('photo')
  @Permission('students', 'write')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit({ name: 'photo-upload', limit: 30, windowSeconds: 900, by: 'user' })
  async uploadPhoto(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.photos.upload(ctx, id, req.headers['content-type'], req.body, requestMeta(req));
  }

  @Delete('photo')
  @Permission('students', 'write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removePhoto(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.photos.remove(ctx, id, requestMeta(req));
  }

  @Get('photo-url')
  @Permission('students', 'read')
  @Header('Cache-Control', 'no-store')
  photoUrl(@Ctx() ctx: AccessContext, @Param('id', uuid()) id: string): Promise<PhotoUrlResponse> {
    return this.photos.signedUrl(ctx, id);
  }

  @Post('account')
  @Permission('students', 'write')
  @HttpCode(HttpStatus.CREATED)
  @Header('Cache-Control', 'no-store')
  createAccount(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ): Promise<AccountCreatedResponse> {
    return this.accounts.create(ctx, 'student', id, requestMeta(req));
  }

  @Post('account/reset-password')
  @Permission('students', 'write')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @RateLimit({ name: 'family-password-reset', limit: 10, windowSeconds: 900, by: 'user' })
  resetPassword(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ): Promise<TemporaryPasswordResponse> {
    return this.accounts.resetPassword(ctx, 'student', id, requestMeta(req));
  }

  @Patch('account')
  @Permission('students', 'write')
  setAccountStatus(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: AccountStatusSchema }) body: AccountStatusData,
    @Req() req: Request,
  ): Promise<PersonAccountDto> {
    return this.accounts.setStatus(ctx, 'student', id, body, requestMeta(req));
  }
}
