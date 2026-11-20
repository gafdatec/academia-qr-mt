import {
  type ImportBatchDto,
  type ImportBatchSummaryDto,
  type ImportCommitQuery,
  ImportCommitQuerySchema,
  type ImportListQuery,
  ImportListQuerySchema,
  type ImportPreviewDto,
  type ImportPreviewQuery,
  ImportPreviewQuerySchema,
  type Page,
} from '@alq/shared';
import {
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
import { uploadBytes } from './import-file.js';
import { ImportsService } from './imports.service.js';

/**
 * B15 · bulk load from Excel (decision 28): `imports` = SYSTEM_ADMIN only. The .xlsx travels as
 * the raw request body (content type of an Excel workbook, at most 5 MB).
 */
@Controller('imports')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  /** What the file would load, with every problem by sheet/row/column. Writes nothing. */
  @Post('preview')
  @Permission('imports', 'write')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'import-preview', limit: 20, windowSeconds: 900, by: 'user' })
  preview(
    @Query({ schema: ImportPreviewQuerySchema }) q: ImportPreviewQuery,
    @Req() req: Request,
  ): Promise<ImportPreviewDto> {
    return this.imports.preview(uploadBytes(req.body), q);
  }

  /** Loads the valid rows of the SAME file as the preview (`sha256`). */
  @Post()
  @Permission('imports', 'write')
  @RateLimit({ name: 'import-load', limit: 5, windowSeconds: 900, by: 'user' })
  load(
    @Ctx() ctx: AccessContext,
    @Query({ schema: ImportCommitQuerySchema }) q: ImportCommitQuery,
    @Req() req: Request,
  ): Promise<ImportBatchDto> {
    return this.imports.load(ctx, uploadBytes(req.body), q, requestMeta(req));
  }

  @Get()
  @Permission('imports', 'read')
  list(
    @Query({ schema: ImportListQuerySchema }) q: ImportListQuery,
  ): Promise<Page<ImportBatchSummaryDto>> {
    return this.imports.list(q);
  }

  @Get(':id')
  @Permission('imports', 'read')
  findOne(@Param('id', new ParseUUIDPipe()) id: string): Promise<ImportBatchDto> {
    return this.imports.findOne(id);
  }
}
