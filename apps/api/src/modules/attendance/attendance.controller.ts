import {
  type AttendanceCorrectionData,
  AttendanceCorrectionSchema,
  type AttendanceDto,
  type AttendanceListQuery,
  AttendanceListQuerySchema,
  type AttendanceManualData,
  AttendanceManualSchema,
  type AttendanceScanData,
  type AttendanceScanResultDto,
  AttendanceScanSchema,
  type AttendanceSessionDto,
  type AttendanceSessionQuery,
  AttendanceSessionQuerySchema,
  type Page,
  type StudentAttendanceQuery,
  StudentAttendanceQuerySchema,
  type StudentCalendarDto,
  type StudentCalendarQuery,
  StudentCalendarQuerySchema,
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
import { Ctx, Permission, RequireSite } from '../../common/auth/decorators.js';
import { requestMeta } from '../../common/auth/request-meta.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { AttendanceQueryService } from './attendance-query.service.js';
import { ManualAttendanceService } from './manual-attendance.service.js';
import { ScanService } from './scan.service.js';
import { StudentCalendarService } from './student-calendar.service.js';

const uuid = () => new ParseUUIDPipe();

/** Attendance: staff in site scope. Families read a student's history under /students/:id. */
@Controller('attendance')
export class AttendanceController {
  constructor(
    private readonly scans: ScanService,
    private readonly manual: ManualAttendanceService,
    private readonly queries: AttendanceQueryService,
  ) {}

  /** QR check-in at the active site. 200 with `result` RECORDED | ALREADY_RECORDED. */
  @Post('scan')
  @Permission('attendance', 'write')
  @RequireSite()
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'attendance-scan', limit: 600, windowSeconds: 900, by: 'user' })
  scan(
    @Ctx() ctx: AccessContext,
    @Body({ schema: AttendanceScanSchema }) body: AttendanceScanData,
  ): Promise<AttendanceScanResultDto> {
    return this.scans.scan(ctx, body);
  }

  @Post()
  @Permission('attendance', 'write')
  @HttpCode(HttpStatus.CREATED)
  @RateLimit({ name: 'attendance-manual', limit: 300, windowSeconds: 900, by: 'user' })
  create(
    @Ctx() ctx: AccessContext,
    @Body({ schema: AttendanceManualSchema }) body: AttendanceManualData,
    @Req() req: Request,
  ): Promise<AttendanceDto> {
    return this.manual.create(ctx, body, requestMeta(req));
  }

  /** Declared before `:id` so "session" is never parsed as an id. */
  @Get('session')
  @Permission('attendance', 'read')
  session(
    @Ctx() ctx: AccessContext,
    @Query({ schema: AttendanceSessionQuerySchema }) query: AttendanceSessionQuery,
  ): Promise<AttendanceSessionDto> {
    return this.queries.session(ctx, query);
  }

  @Get()
  @Permission('attendance', 'read')
  list(
    @Ctx() ctx: AccessContext,
    @Query({ schema: AttendanceListQuerySchema }) query: AttendanceListQuery,
  ): Promise<Page<AttendanceDto>> {
    return this.queries.list(ctx, query);
  }

  @Get(':id')
  @Permission('attendance', 'read')
  get(@Ctx() ctx: AccessContext, @Param('id', uuid()) id: string): Promise<AttendanceDto> {
    return this.queries.findOne(ctx, id);
  }

  @Patch(':id')
  @Permission('attendance', 'write')
  @RateLimit({ name: 'attendance-correct', limit: 120, windowSeconds: 900, by: 'user' })
  correct(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: AttendanceCorrectionSchema }) body: AttendanceCorrectionData,
    @Req() req: Request,
  ): Promise<AttendanceDto> {
    return this.manual.correct(ctx, id, body, requestMeta(req));
  }
}

/** `GET /students/:id/attendance`: every role, scoped like the student itself. */
@Controller('students/:id')
export class StudentAttendanceController {
  constructor(
    private readonly queries: AttendanceQueryService,
    private readonly calendars: StudentCalendarService,
  ) {}

  @Get('attendance')
  @Permission('attendance', 'read')
  history(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Query({ schema: StudentAttendanceQuerySchema }) query: StudentAttendanceQuery,
  ): Promise<Page<AttendanceDto>> {
    return this.queries.forStudent(ctx, id, query);
  }

  /** Month view: classes, attendance, leaves, cancellations and makeup credits. */
  @Get('calendar')
  @Permission('attendance', 'read')
  @RateLimit({ name: 'student-calendar', limit: 300, windowSeconds: 900, by: 'user' })
  calendar(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Query({ schema: StudentCalendarQuerySchema }) query: StudentCalendarQuery,
  ): Promise<StudentCalendarDto> {
    return this.calendars.calendar(ctx, id, query);
  }
}
