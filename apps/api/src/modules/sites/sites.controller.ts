import {
  type Page,
  type SiteCreateData,
  SiteCreateSchema,
  type SiteDto,
  type SiteListQuery,
  SiteListQuerySchema,
  type SiteUpdateData,
  SiteUpdateSchema,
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
import { SitesService } from './sites.service.js';

/** Bodies and queries are validated once, by the global Standard Schema pipe. */
@Controller('sites')
export class SitesController {
  constructor(private readonly sites: SitesService) {}

  @Get()
  @Permission('sites', 'read')
  list(
    @Ctx() ctx: AccessContext,
    @Query({ schema: SiteListQuerySchema }) query: SiteListQuery,
  ): Promise<Page<SiteDto>> {
    return this.sites.list(ctx, query);
  }

  @Get(':id')
  @Permission('sites', 'read')
  get(@Ctx() ctx: AccessContext, @Param('id', new ParseUUIDPipe()) id: string): Promise<SiteDto> {
    return this.sites.findOne(ctx, id);
  }

  @Post()
  @Permission('sites', 'write')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Ctx() ctx: AccessContext,
    @Body({ schema: SiteCreateSchema }) body: SiteCreateData,
    @Req() req: Request,
  ): Promise<SiteDto> {
    return this.sites.create(ctx, body, requestMeta(req));
  }

  @Patch(':id')
  @Permission('sites', 'write')
  update(
    @Ctx() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body({ schema: SiteUpdateSchema }) body: SiteUpdateData,
    @Req() req: Request,
  ): Promise<SiteDto> {
    return this.sites.update(ctx, id, body, requestMeta(req));
  }

  @Delete(':id')
  @Permission('sites', 'write')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Ctx() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.sites.remove(ctx, id, requestMeta(req));
  }

  @Post(':id/restore')
  @Permission('sites', 'write')
  @HttpCode(HttpStatus.OK)
  restore(
    @Ctx() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<SiteDto> {
    return this.sites.restore(ctx, id, requestMeta(req));
  }
}
