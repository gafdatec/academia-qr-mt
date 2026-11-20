import {
  type FeePlanCreateData,
  FeePlanCreateSchema,
  type FeePlanDto,
  type FeePlanListQuery,
  FeePlanListQuerySchema,
  type FeePlanUpdateData,
  FeePlanUpdateSchema,
  type Page,
} from '@alq/shared';
import {
  Body,
  Controller,
  Get,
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
import { FeePlansService } from './fee-plans.service.js';

/**
 * Fee plans (`groups` resource: schedules, plans and enrollments form one catalog). Staff in
 * site scope; no DELETE (archive with `isActive: false`).
 */
@Controller('fee-plans')
export class FeePlansController {
  constructor(private readonly plans: FeePlansService) {}

  @Get()
  @Permission('groups', 'read')
  list(
    @Ctx() ctx: AccessContext,
    @Query({ schema: FeePlanListQuerySchema }) query: FeePlanListQuery,
  ): Promise<Page<FeePlanDto>> {
    return this.plans.list(ctx, query);
  }

  @Get(':id')
  @Permission('groups', 'read')
  get(
    @Ctx() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<FeePlanDto> {
    return this.plans.findOne(ctx, id);
  }

  @Post()
  @Permission('groups', 'write')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Ctx() ctx: AccessContext,
    @Body({ schema: FeePlanCreateSchema }) body: FeePlanCreateData,
    @Req() req: Request,
  ): Promise<FeePlanDto> {
    return this.plans.create(ctx, body, requestMeta(req));
  }

  @Patch(':id')
  @Permission('groups', 'write')
  update(
    @Ctx() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body({ schema: FeePlanUpdateSchema }) body: FeePlanUpdateData,
    @Req() req: Request,
  ): Promise<FeePlanDto> {
    return this.plans.update(ctx, id, body, requestMeta(req));
  }
}
