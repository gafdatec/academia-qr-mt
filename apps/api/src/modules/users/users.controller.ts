import {
  type Page,
  type TemporaryPasswordResponse,
  type UserCreateData,
  type UserCreatedResponse,
  UserCreateSchema,
  type UserDto,
  type UserListQuery,
  UserListQuerySchema,
  type UserUpdateData,
  UserUpdateSchema,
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
import { UserLifecycleService } from './user-lifecycle.service.js';
import { UsersService } from './users.service.js';

/**
 * B14 (B5 finding): every write is rate limited per admin (create, update, delete, restore,
 * unlock); the password reset keeps its stricter limit.
 */
const USERS_WRITE_LIMIT = {
  name: 'users-write',
  limit: 120,
  windowSeconds: 900,
  by: 'user',
} as const;

/** SYSTEM_ADMIN only (permission matrix). Responses with a temporary password are no-store. */
@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly lifecycle: UserLifecycleService,
  ) {}

  @Get()
  @Permission('users', 'read')
  list(@Query({ schema: UserListQuerySchema }) query: UserListQuery): Promise<Page<UserDto>> {
    return this.users.list(query);
  }

  @Get(':id')
  @Permission('users', 'read')
  get(@Param('id', new ParseUUIDPipe()) id: string): Promise<UserDto> {
    return this.users.findOne(id);
  }

  @Post()
  @Permission('users', 'write')
  @RateLimit(USERS_WRITE_LIMIT)
  @HttpCode(HttpStatus.CREATED)
  @Header('Cache-Control', 'no-store')
  create(
    @Ctx() ctx: AccessContext,
    @Body({ schema: UserCreateSchema }) body: UserCreateData,
    @Req() req: Request,
  ): Promise<UserCreatedResponse> {
    return this.users.create(ctx, body, requestMeta(req));
  }

  @Patch(':id')
  @Permission('users', 'write')
  @RateLimit(USERS_WRITE_LIMIT)
  update(
    @Ctx() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body({ schema: UserUpdateSchema }) body: UserUpdateData,
    @Req() req: Request,
  ): Promise<UserDto> {
    return this.users.update(ctx, id, body, requestMeta(req));
  }

  @Delete(':id')
  @Permission('users', 'write')
  @RateLimit(USERS_WRITE_LIMIT)
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Ctx() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.lifecycle.remove(ctx, id, requestMeta(req));
  }

  @Post(':id/restore')
  @Permission('users', 'write')
  @RateLimit(USERS_WRITE_LIMIT)
  @HttpCode(HttpStatus.OK)
  restore(
    @Ctx() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<UserDto> {
    return this.lifecycle.restore(ctx, id, requestMeta(req));
  }

  @Post(':id/reset-password')
  @Permission('users', 'write')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @RateLimit({ name: 'admin-password-reset', limit: 10, windowSeconds: 900, by: 'user' })
  resetPassword(
    @Ctx() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<TemporaryPasswordResponse> {
    return this.lifecycle.resetPassword(ctx, id, requestMeta(req));
  }

  @Post(':id/unlock')
  @Permission('users', 'write')
  @RateLimit(USERS_WRITE_LIMIT)
  @HttpCode(HttpStatus.NO_CONTENT)
  async unlock(
    @Ctx() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.lifecycle.unlock(ctx, id, requestMeta(req));
  }
}
