import {
  LEGAL_DOCUMENT_IDS,
  type LegalAcceptanceDto,
  type LegalAcceptData,
  LegalAcceptSchema,
  type LegalDocumentDto,
  type LegalDocumentId,
  type LegalIndexItemDto,
  type LegalVersionDto,
  type SubscriptionStatusDto,
} from '@alq/shared';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  type PipeTransform,
  Post,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AccessContext } from '../../common/auth/access-context.js';
import { AllowWhenSuspended, Ctx, Permission, Public } from '../../common/auth/decorators.js';
import { requestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { LegalService } from './legal.service.js';

const PUBLIC_IDS = Object.fromEntries(LEGAL_DOCUMENT_IDS.map((id) => [id, id]));
const notFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Document not found.' });
const docPipe = () => new ParseEnumPipe(PUBLIC_IDS, { exceptionFactory: notFound });

/** B18: "major.minor" or 404 (never reaches the catalog lookup with anything else). */
class VersionPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!/^\d{1,3}\.\d{1,3}$/.test(value)) throw notFound();
    return value;
  }
}

/**
 * Legal documents filled with the academy data (decision 37). Static routes first: `:doc`
 * only takes a document id.
 */
@Controller('legal')
@AllowWhenSuspended()
export class LegalController {
  constructor(private readonly legal: LegalService) {}

  /** B18 · public index of the public documents (title, page, version, upcoming version). */
  @Get()
  @Public()
  @RateLimit({ name: 'legal-public', limit: 120, windowSeconds: 900 })
  index(): Promise<LegalIndexItemDto[]> {
    return this.legal.index();
  }

  /**
   * The three documents as the activation screen shows them (with their SHA-256). SYSTEM_ADMIN
   * only (audit F22-A): the DPA carries the owner's full DNI / CE and address.
   */
  @Get('preview')
  @Permission('legal', 'read')
  preview(): Promise<LegalDocumentDto[]> {
    return this.legal.preview();
  }

  @Get('acceptances')
  @Permission('legal', 'read')
  list(): Promise<LegalAcceptanceDto[]> {
    return this.legal.list();
  }

  @Post('acceptances')
  @Permission('legal', 'write')
  @RateLimit({ name: 'legal-accept', limit: 10, windowSeconds: 900, by: 'user' })
  accept(
    @Ctx() ctx: AccessContext,
    @Body({ schema: LegalAcceptSchema }) body: LegalAcceptData,
    @Req() req: Request,
  ): Promise<{ acceptanceIds: string[]; status: SubscriptionStatusDto }> {
    return this.legal.accept(ctx, body, requestMeta(req));
  }

  /** Printable copy of an accepted document (HTML → PDF from the browser). */
  @Get('acceptances/:id/document')
  @Permission('legal', 'read')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @Header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'")
  document(@Param('id', new ParseUUIDPipe()) id: string): Promise<string> {
    return this.legal.documentHtml(id);
  }

  /** B18 · public: versions of `terms` / `privacy`, newest first (DPA → 404). */
  @Get(':doc/versions')
  @Public()
  @RateLimit({ name: 'legal-public', limit: 120, windowSeconds: 900 })
  versions(@Param('doc', docPipe()) doc: LegalDocumentId): Promise<LegalVersionDto[]> {
    return this.legal.versions(doc);
  }

  /** B18 · public: one published version (previous, current or upcoming). */
  @Get(':doc/versions/:version')
  @Public()
  @RateLimit({ name: 'legal-public', limit: 120, windowSeconds: 900 })
  version(
    @Param('doc', docPipe()) doc: LegalDocumentId,
    @Param('version', new VersionPipe()) version: string,
  ): Promise<LegalDocumentDto> {
    return this.legal.publicDocument(doc, version);
  }

  /** Public: `/legal/terms` and `/legal/privacy` (the web pages `LEGAL_PAGE_PATHS`, F23). */
  @Get(':doc')
  @Public()
  @RateLimit({ name: 'legal-public', limit: 120, windowSeconds: 900 })
  publicDocument(@Param('doc', docPipe()) doc: LegalDocumentId): Promise<LegalDocumentDto> {
    return this.legal.publicDocument(doc);
  }
}
