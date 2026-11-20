import {
  type StudentUniformDto,
  type UniformDeliveryCreateData,
  UniformDeliveryCreateSchema,
  type UniformDeliveryDto,
  type UniformDeliveryRevokeData,
  UniformDeliveryRevokeSchema,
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
import { UniformsService } from './uniforms.service.js';

const uuid = () => new ParseUUIDPipe();

/** B13 · uniform deliveries of a student (families read, managers write). */
@Controller()
export class UniformsController {
  constructor(private readonly uniforms: UniformsService) {}

  @Get('students/:id/uniform-deliveries')
  @Permission('students', 'read')
  list(@Ctx() ctx: AccessContext, @Param('id', uuid()) id: string): Promise<StudentUniformDto> {
    return this.uniforms.ofStudent(ctx, id);
  }

  @Post('students/:id/uniform-deliveries')
  @Permission('students', 'write')
  @HttpCode(HttpStatus.CREATED)
  @RateLimit({ name: 'uniform-delivery', limit: 120, windowSeconds: 900, by: 'user' })
  deliver(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: UniformDeliveryCreateSchema }) body: UniformDeliveryCreateData,
    @Req() req: Request,
  ): Promise<UniformDeliveryDto> {
    return this.uniforms.deliver(ctx, id, body, requestMeta(req));
  }

  @Post('uniform-deliveries/:id/revoke')
  @Permission('students', 'write')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'uniform-delivery', limit: 120, windowSeconds: 900, by: 'user' })
  revoke(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: UniformDeliveryRevokeSchema }) body: UniformDeliveryRevokeData,
    @Req() req: Request,
  ): Promise<UniformDeliveryDto> {
    return this.uniforms.revoke(ctx, id, body, requestMeta(req));
  }
}
