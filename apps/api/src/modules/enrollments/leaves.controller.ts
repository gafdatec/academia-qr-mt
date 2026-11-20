import {
  type LeaveCancelData,
  LeaveCancelSchema,
  type LeaveCreateData,
  LeaveCreateSchema,
  type LeaveDto,
  type LeaveEndEarlyData,
  LeaveEndEarlySchema,
  type LeaveResultDto,
} from '@alq/shared';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AccessContext } from '../../common/auth/access-context.js';
import { Ctx, Permission } from '../../common/auth/decorators.js';
import { requestMeta } from '../../common/auth/request-meta.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { LeavesService } from './leaves.service.js';

const uuid = () => new ParseUUIDPipe();

/** B13 · leaves (descanso) of an enrollment. Families read them; managers write. */
@Controller()
export class LeavesController {
  constructor(private readonly leaves: LeavesService) {}

  @Get('enrollments/:id/leaves')
  @Permission('groups', 'read')
  list(@Ctx() ctx: AccessContext, @Param('id', uuid()) id: string): Promise<LeaveDto[]> {
    return this.leaves.list(ctx, id);
  }

  @Post('enrollments/:id/leaves')
  @Permission('groups', 'write')
  @HttpCode(HttpStatus.CREATED)
  @RateLimit({ name: 'leave-write', limit: 60, windowSeconds: 900, by: 'user' })
  create(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: LeaveCreateSchema }) body: LeaveCreateData,
    @Req() req: Request,
  ): Promise<LeaveResultDto> {
    return this.leaves.create(ctx, id, body, requestMeta(req));
  }

  @Post('leaves/:id/end-early')
  @Permission('groups', 'write')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'leave-write', limit: 60, windowSeconds: 900, by: 'user' })
  endEarly(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: LeaveEndEarlySchema }) body: LeaveEndEarlyData,
    @Req() req: Request,
  ): Promise<LeaveResultDto> {
    return this.leaves.endEarly(ctx, id, body, requestMeta(req));
  }

  @Post('leaves/:id/cancel')
  @Permission('groups', 'write')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'leave-write', limit: 60, windowSeconds: 900, by: 'user' })
  cancel(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: LeaveCancelSchema }) body: LeaveCancelData,
    @Req() req: Request,
  ): Promise<LeaveResultDto> {
    return this.leaves.cancel(ctx, id, body, requestMeta(req));
  }
}
