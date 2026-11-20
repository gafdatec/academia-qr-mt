import {
  type GroupCreateData,
  GroupCreateSchema,
  type GroupDto,
  type GroupListQuery,
  GroupListQuerySchema,
  type GroupScheduleCreateData,
  GroupScheduleCreateSchema,
  type GroupScheduleUpdateData,
  GroupScheduleUpdateSchema,
  type GroupUpdateData,
  GroupUpdateSchema,
  type Page,
} from '@alq/shared';
import {
  Body,
  Controller,
  Delete,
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
import { GroupSchedulesService } from './group-schedules.service.js';
import { GroupsService } from './groups.service.js';

const uuid = () => new ParseUUIDPipe();

/**
 * Groups and their weekly schedule. Staff in site scope: SYSTEM_ADMIN / SITE_ADMIN write,
 * GENERAL_ADMIN reads. Families get 403 here (their view is `/students/:id/schedule`).
 */
@Controller('groups')
export class GroupsController {
  constructor(
    private readonly groups: GroupsService,
    private readonly schedules: GroupSchedulesService,
  ) {}

  @Get()
  @Permission('groups', 'read')
  list(
    @Ctx() ctx: AccessContext,
    @Query({ schema: GroupListQuerySchema }) query: GroupListQuery,
  ): Promise<Page<GroupDto>> {
    return this.groups.list(ctx, query);
  }

  @Get(':id')
  @Permission('groups', 'read')
  get(@Ctx() ctx: AccessContext, @Param('id', uuid()) id: string): Promise<GroupDto> {
    return this.groups.findOne(ctx, id);
  }

  @Post()
  @Permission('groups', 'write')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Ctx() ctx: AccessContext,
    @Body({ schema: GroupCreateSchema }) body: GroupCreateData,
    @Req() req: Request,
  ): Promise<GroupDto> {
    return this.groups.create(ctx, body, requestMeta(req));
  }

  @Patch(':id')
  @Permission('groups', 'write')
  update(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: GroupUpdateSchema }) body: GroupUpdateData,
    @Req() req: Request,
  ): Promise<GroupDto> {
    return this.groups.update(ctx, id, body, requestMeta(req));
  }

  @Delete(':id')
  @Permission('groups', 'write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.groups.remove(ctx, id, requestMeta(req));
  }

  @Post(':id/restore')
  @Permission('groups', 'write')
  @HttpCode(HttpStatus.OK)
  restore(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ): Promise<GroupDto> {
    return this.groups.restore(ctx, id, requestMeta(req));
  }

  @Post(':id/schedules')
  @Permission('groups', 'write')
  @HttpCode(HttpStatus.CREATED)
  addSchedule(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: GroupScheduleCreateSchema }) body: GroupScheduleCreateData,
    @Req() req: Request,
  ): Promise<GroupDto> {
    return this.schedules.add(ctx, id, body, requestMeta(req));
  }

  @Patch(':id/schedules/:scheduleId')
  @Permission('groups', 'write')
  updateSchedule(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Param('scheduleId', uuid()) scheduleId: string,
    @Body({ schema: GroupScheduleUpdateSchema }) body: GroupScheduleUpdateData,
    @Req() req: Request,
  ): Promise<GroupDto> {
    return this.schedules.update(ctx, id, scheduleId, body, requestMeta(req));
  }

  @Delete(':id/schedules/:scheduleId')
  @Permission('groups', 'write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeSchedule(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Param('scheduleId', uuid()) scheduleId: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.schedules.remove(ctx, id, scheduleId, requestMeta(req));
  }
}
