import {
  type DeviceListQuery,
  DeviceListQuerySchema,
  type Page,
  type RegisterDeviceInput,
  RegisterDeviceSchema,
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
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AccessContext } from '../../common/auth/access-context.js';
import { Ctx, Permission } from '../../common/auth/decorators.js';
import { requestMeta } from '../../common/auth/request-meta.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { DevicesService, type DeviceView } from './devices.service.js';

@Controller('devices')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  /** Registers (or refreshes) the caller's device. Idempotent → always 200. */
  @Post()
  @Permission('devices', 'write')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'device-register', limit: 30, windowSeconds: 900, by: 'user' })
  register(
    @Ctx() ctx: AccessContext,
    @Body({ schema: RegisterDeviceSchema }) body: RegisterDeviceInput,
    @Req() req: Request,
  ): Promise<DeviceView> {
    return this.devices.register(ctx, body, requestMeta(req));
  }

  @Get()
  @Permission('devices', 'read')
  list(
    @Ctx() ctx: AccessContext,
    @Query({ schema: DeviceListQuerySchema }) query: DeviceListQuery,
  ): Promise<Page<DeviceView>> {
    return this.devices.list(ctx, query);
  }

  /** SYSTEM_ADMIN only (lost/stolen phone): its pending offline batches will be rejected. */
  @Post(':id/revoke')
  @Permission('devices', 'revoke')
  @HttpCode(HttpStatus.OK)
  revoke(
    @Ctx() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<DeviceView> {
    return this.devices.revoke(ctx, id, requestMeta(req));
  }
}
