import { createReadStream } from 'node:fs';
import {
  type ProvisionAcademy,
  ProvisionAcademySchema,
  type ProvisionedAcademyDto,
  type ProvisionedBrand,
  ProvisionedBrandSchema,
  type ProvisionedListDto,
  type ProvisionedState,
  ProvisionedStateSchema,
  type ProvisionResultDto,
  type PurgeAcademy,
  PurgeAcademySchema,
  type PurgeResultDto,
} from '@alq/shared';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Public, WithoutAcademy } from '../../common/auth/decorators.js';
import { requestMeta } from '../../common/auth/request-meta.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { ProvisioningGuard } from './provisioning.guard.js';
import { ProvisioningService } from './provisioning.service.js';

const IdSchema = z.object({ id: z.uuid() });
type Id = z.output<typeof IdSchema>;
const ExportSchema = z.object({ redact: z.enum(['0', '1']).default('0') }).strict();

/**
 * PB14 · `/api/v1/provisioning/*`: the Panel Acadexy, through the `app` subdomain of the pool.
 * `@Public` for the session guards; {@link ProvisioningGuard} checks the signature of each request.
 */
@Controller('provisioning/academies')
@Public()
@WithoutAcademy()
@UseGuards(ProvisioningGuard)
@RateLimit({ name: 'provisioning', limit: 1_200, windowSeconds: 900 })
export class ProvisioningController {
  constructor(private readonly provisioning: ProvisioningService) {}

  @Get()
  list(): Promise<ProvisionedListDto> {
    return this.provisioning.list();
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  create(
    @Req() req: Request,
    @Body({ schema: ProvisionAcademySchema }) body: ProvisionAcademy,
  ): Promise<ProvisionResultDto> {
    return this.provisioning.create(body, requestMeta(req));
  }

  @Get(':id')
  get(@Param({ schema: IdSchema }) { id }: Id): Promise<ProvisionedAcademyDto> {
    return this.provisioning.get(id);
  }

  @Put(':id/state')
  state(
    @Param({ schema: IdSchema }) { id }: Id,
    @Body({ schema: ProvisionedStateSchema }) body: ProvisionedState,
  ): Promise<ProvisionedAcademyDto> {
    return this.provisioning.setState(id, body);
  }

  @Put(':id/brand')
  brand(
    @Param({ schema: IdSchema }) { id }: Id,
    @Body({ schema: ProvisionedBrandSchema }) body: ProvisionedBrand,
  ): Promise<ProvisionedAcademyDto> {
    return this.provisioning.setBrand(id, body);
  }

  /** The raw bytes of the image (its first bytes decide the type, not the header). */
  @Put(':id/logo')
  logo(
    @Param({ schema: IdSchema }) { id }: Id,
    @Req() req: Request,
  ): Promise<ProvisionedAcademyDto> {
    return this.provisioning.setLogo(id, req.body);
  }

  @Delete(':id/logo')
  removeLogo(@Param({ schema: IdSchema }) { id }: Id): Promise<ProvisionedAcademyDto> {
    return this.provisioning.removeLogo(id);
  }

  @Post(':id/access-link')
  @HttpCode(HttpStatus.OK)
  accessLink(@Param({ schema: IdSchema }) { id }: Id): Promise<{ sent: boolean }> {
    return this.provisioning.resendAccess(id);
  }

  @Get(':id/export')
  async export(
    @Param({ schema: IdSchema }) { id }: Id,
    @Query({ schema: ExportSchema }) { redact }: z.output<typeof ExportSchema>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { path, done } = await this.provisioning.export(id, redact === '1');
    // Gone as soon as the answer ends, also when the Panel hangs up halfway.
    res.once('close', () => void done());
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(createReadStream(path), { type: 'application/gzip' });
  }

  @Post(':id/deletion')
  @HttpCode(HttpStatus.OK)
  markForDeletion(@Param({ schema: IdSchema }) { id }: Id): Promise<ProvisionedAcademyDto> {
    return this.provisioning.mark(id, true);
  }

  @Delete(':id/deletion')
  keep(@Param({ schema: IdSchema }) { id }: Id): Promise<ProvisionedAcademyDto> {
    return this.provisioning.mark(id, false);
  }

  @Post(':id/purge')
  @HttpCode(HttpStatus.OK)
  purge(
    @Param({ schema: IdSchema }) { id }: Id,
    @Body({ schema: PurgeAcademySchema }) body: PurgeAcademy,
  ): Promise<PurgeResultDto> {
    return this.provisioning.purge(id, body);
  }
}
