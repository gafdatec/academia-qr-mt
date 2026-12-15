import {
  type QrCodeDto,
  type QrPublicKeyDto,
  type QrRotateData,
  QrRotateSchema,
} from '@alq/shared';
import {
  Body,
  Controller,
  Get,
  Header,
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
import { QrService } from './qr.service.js';
import { QrVerifier } from './qr-verifier.js';

const uuid = () => new ParseUUIDPipe();

/** A student's QR: every role that may see the student; rotation for managers only. */
@Controller('students/:id/qr')
export class StudentQrController {
  constructor(private readonly qr: QrService) {}

  @Get()
  @Permission('qr', 'read')
  @Header('Cache-Control', 'no-store')
  @RateLimit({ name: 'qr-read', limit: 120, windowSeconds: 900, by: 'user' })
  get(@Ctx() ctx: AccessContext, @Param('id', uuid()) id: string): Promise<QrCodeDto> {
    return this.qr.get(ctx, id);
  }

  @Post('rotate')
  @Permission('qr', 'write')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @RateLimit({ name: 'qr-rotate', limit: 30, windowSeconds: 900, by: 'user' })
  rotate(
    @Ctx() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body({ schema: QrRotateSchema }) body: QrRotateData,
    @Req() req: Request,
  ): Promise<QrCodeDto> {
    return this.qr.rotate(ctx, id, body, requestMeta(req));
  }
}

/** Public key of the QR signature (not secret, but only served to signed-in users). */
@Controller('qr')
export class QrKeyController {
  constructor(private readonly verifier: QrVerifier) {}

  @Get('public-key')
  @Permission('qr', 'read')
  publicKey(): Promise<QrPublicKeyDto> {
    return this.verifier.publicKeys();
  }
}
