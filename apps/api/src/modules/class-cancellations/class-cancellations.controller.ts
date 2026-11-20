import type { Prisma } from '@alq/database';
import {
  type ClassCancellationCreateData,
  ClassCancellationCreateSchema,
  type ClassCancellationDto,
  type ClassCancellationListQuery,
  ClassCancellationListQuerySchema,
  type ClassCancellationRevokeData,
  ClassCancellationRevokeSchema,
  limaClock,
  type MakeupCreditDto,
  type Page,
} from '@alq/shared';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { type AccessContext, scopeWhere } from '../../common/auth/access-context.js';
import { Ctx, Permission } from '../../common/auth/decorators.js';
import { requestMeta } from '../../common/auth/request-meta.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { studentNotFound } from '../people/people.db.js';
import { toDbDate } from '../people/people.mapper.js';
import { studentVisibleWhere } from '../people/people-scope.js';
import {
  CANCELLATION_SELECT,
  CREDIT_SELECT,
  toCancellationDto,
  toCreditDto,
} from './class-cancellations.mapper.js';
import { ClassCancellationsService } from './class-cancellations.service.js';

const uuid = () => new ParseUUIDPipe();

/** Read side: staff listing (site scope) and a student's credits (staff, family, student). */
@Injectable()
export class ClassCancellationsQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async list(
    ctx: AccessContext,
    query: ClassCancellationListQuery,
  ): Promise<Page<ClassCancellationDto>> {
    const and: Prisma.ClassCancellationWhereInput[] = [scopeWhere(ctx)];
    if (query.groupId) and.push({ groupId: query.groupId });
    if (query.from) and.push({ sessionDate: { gte: toDbDate(query.from) } });
    if (query.to) and.push({ sessionDate: { lte: toDbDate(query.to) } });
    if (!query.includeRevoked) and.push({ revokedAt: null });
    const where = { AND: and };
    const db = this.prisma.client;
    const [total, rows] = await db.$transaction([
      db.classCancellation.count({ where }),
      db.classCancellation.findMany({
        where,
        orderBy: [{ sessionDate: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: CANCELLATION_SELECT,
      }),
    ]);
    return {
      items: rows.map(toCancellationDto),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async credits(ctx: AccessContext, studentId: string): Promise<MakeupCreditDto[]> {
    const db = this.prisma.client;
    const student = await db.student.findFirst({
      where: { AND: [{ id: studentId }, studentVisibleWhere(ctx)], deletedAt: null },
      select: { id: true },
    });
    if (!student) throw studentNotFound();
    const today = limaClock(this.clock.now()).date;
    const rows = await db.makeupCredit.findMany({
      where: { studentId },
      orderBy: [{ expiresOn: 'asc' }, { id: 'asc' }],
      take: 100,
      select: CREDIT_SELECT,
    });
    return rows.map((r) => toCreditDto(r, today));
  }
}

/** Class cancellations: staff in site scope; writes by SYSTEM/SITE_ADMIN (attendance.write). */
@Controller('class-cancellations')
export class ClassCancellationsController {
  constructor(
    private readonly service: ClassCancellationsService,
    private readonly queries: ClassCancellationsQueryService,
  ) {}

  @Post()
  @Permission('attendance', 'write')
  @HttpCode(HttpStatus.CREATED)
  @RateLimit({ name: 'class-cancel', limit: 60, windowSeconds: 900, by: 'user' })
  create(
    @Ctx() ctx: AccessContext,
    @Body({ schema: ClassCancellationCreateSchema }) body: ClassCancellationCreateData,
    @Req() req: Request,
  ): Promise<ClassCancellationDto> {
    return this.service.create(ctx, body, requestMeta(req));
  }

  @Get()
  @Permission('attendance', 'read')
  list(
    @Ctx() ctx: AccessContext,
    @Query({ schema: ClassCancellationListQuerySchema }) query: ClassCancellationListQuery,
  ): Promise<Page<ClassCancellationDto>> {
    return this.queries.list(ctx, query);
  }

  @Post(':id/revoke')
  @Permission('attendance', 'write')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'class-cancel', limit: 60, windowSeconds: 900, by: 'user' })
  revoke(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: ClassCancellationRevokeSchema }) body: ClassCancellationRevokeData,
    @Req() req: Request,
  ): Promise<ClassCancellationDto> {
    return this.service.revoke(ctx, id, body, requestMeta(req));
  }
}

/** `GET /students/:id/makeup-credits`: every role, scoped like the student itself. */
@Controller('students/:id')
export class StudentMakeupCreditsController {
  constructor(private readonly queries: ClassCancellationsQueryService) {}

  @Get('makeup-credits')
  @Permission('attendance', 'read')
  credits(@Ctx() ctx: AccessContext, @Param('id', uuid()) id: string): Promise<MakeupCreditDto[]> {
    return this.queries.credits(ctx, id);
  }
}
