import {
  type Page,
  type StudentCreateData,
  StudentCreateSchema,
  type StudentDto,
  type StudentListQuery,
  StudentListQuerySchema,
  type StudentSummaryDto,
  type StudentUpdateData,
  StudentUpdateSchema,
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
import { StudentLifecycleService } from './student-lifecycle.service.js';
import { StudentsService } from './students.service.js';

/**
 * Students CRUD. Reads: every role (staff in scope, guardians their children, a student
 * themselves). Writes: SYSTEM_ADMIN / SITE_ADMIN in scope (permission matrix).
 */
@Controller('students')
export class StudentsController {
  constructor(
    private readonly students: StudentsService,
    private readonly lifecycle: StudentLifecycleService,
  ) {}

  @Get()
  @Permission('students', 'read')
  list(
    @Ctx() ctx: AccessContext,
    @Query({ schema: StudentListQuerySchema }) query: StudentListQuery,
  ): Promise<Page<StudentSummaryDto>> {
    return this.students.list(ctx, query);
  }

  @Get(':id')
  @Permission('students', 'read')
  get(
    @Ctx() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<StudentDto> {
    return this.students.findOne(ctx, id);
  }

  @Post()
  @Permission('students', 'write')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Ctx() ctx: AccessContext,
    @Body({ schema: StudentCreateSchema }) body: StudentCreateData,
    @Req() req: Request,
  ): Promise<StudentDto> {
    return this.students.create(ctx, body, requestMeta(req));
  }

  @Patch(':id')
  @Permission('students', 'write')
  update(
    @Ctx() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body({ schema: StudentUpdateSchema }) body: StudentUpdateData,
    @Req() req: Request,
  ): Promise<StudentDto> {
    return this.students.update(ctx, id, body, requestMeta(req));
  }

  @Delete(':id')
  @Permission('students', 'write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Ctx() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.lifecycle.remove(ctx, id, requestMeta(req));
  }

  @Post(':id/restore')
  @Permission('students', 'write')
  @HttpCode(HttpStatus.OK)
  restore(
    @Ctx() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<StudentDto> {
    return this.lifecycle.restore(ctx, id, requestMeta(req));
  }
}
