import {
  type EnrollmentCreateData,
  EnrollmentCreateSchema,
  type EnrollmentDto,
  type EnrollmentEndData,
  EnrollmentEndSchema,
  type EnrollmentListQuery,
  EnrollmentListQuerySchema,
  type EnrollmentUpdateData,
  EnrollmentUpdateSchema,
  type Page,
  type StudentScheduleDto,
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
import { EnrollmentChangesService } from './enrollment-changes.service.js';
import { EnrollmentsService } from './enrollments.service.js';
import { StudentScheduleService } from './student-schedule.service.js';

const uuid = () => new ParseUUIDPipe();

/** Enrollments: staff in site scope (`groups` resource). No DELETE: end them instead. */
@Controller('enrollments')
export class EnrollmentsController {
  constructor(
    private readonly enrollments: EnrollmentsService,
    private readonly changes: EnrollmentChangesService,
  ) {}

  @Get()
  @Permission('groups', 'read')
  list(
    @Ctx() ctx: AccessContext,
    @Query({ schema: EnrollmentListQuerySchema }) query: EnrollmentListQuery,
  ): Promise<Page<EnrollmentDto>> {
    return this.enrollments.list(ctx, query);
  }

  @Get(':id')
  @Permission('groups', 'read')
  get(@Ctx() ctx: AccessContext, @Param('id', uuid()) id: string): Promise<EnrollmentDto> {
    return this.enrollments.findOne(ctx, id);
  }

  @Post()
  @Permission('groups', 'write')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Ctx() ctx: AccessContext,
    @Body({ schema: EnrollmentCreateSchema }) body: EnrollmentCreateData,
    @Req() req: Request,
  ): Promise<EnrollmentDto> {
    return this.enrollments.create(ctx, body, requestMeta(req));
  }

  @Patch(':id')
  @Permission('groups', 'write')
  update(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: EnrollmentUpdateSchema }) body: EnrollmentUpdateData,
    @Req() req: Request,
  ): Promise<EnrollmentDto> {
    return this.changes.update(ctx, id, body, requestMeta(req));
  }

  @Post(':id/end')
  @Permission('groups', 'write')
  @HttpCode(HttpStatus.OK)
  end(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: EnrollmentEndSchema }) body: EnrollmentEndData,
    @Req() req: Request,
  ): Promise<EnrollmentDto> {
    return this.changes.end(ctx, id, body, requestMeta(req));
  }
}

/** `GET /students/:id/schedule`: every role, scoped like the student itself. */
@Controller('students/:id')
export class StudentScheduleController {
  constructor(private readonly schedules: StudentScheduleService) {}

  @Get('schedule')
  @Permission('groups', 'read')
  schedule(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
  ): Promise<StudentScheduleDto> {
    return this.schedules.get(ctx, id);
  }
}
