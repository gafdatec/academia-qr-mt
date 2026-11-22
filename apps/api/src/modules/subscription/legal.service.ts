import {
  escapeHtml,
  LEGAL_TEMPLATES,
  type LegalAcceptanceDto,
  type LegalAcceptData,
  type LegalDocumentDto,
  type LegalDocumentId,
  legalDate,
  legalMarkdownToHtml,
  maskDocument,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { MailService } from '../../infra/mail/mail.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { LegalAcceptancesWriter } from './legal-acceptances.writer.js';
import { LegalDocumentsService, sha256Hex } from './legal-documents.service.js';
import { SubscriptionService } from './subscription.service.js';

const LIST_SELECT = {
  id: true,
  documentId: true,
  version: true,
  contentSha256: true,
  acceptedAt: true,
  profileSnapshot: true,
  user: { select: { id: true, firstName: true, lastName: true } },
} as const;

const notFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Document not found.' });

/** Public legal pages, the activation preview and the accepted copies (decision 37). */
@Injectable()
export class LegalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly documents: LegalDocumentsService,
    private readonly writer: LegalAcceptancesWriter,
    private readonly subscription: SubscriptionService,
  ) {}

  preview(): Promise<LegalDocumentDto[]> {
    return this.documents.preview(this.prisma.client);
  }

  /** Public: terms and privacy policy (the DPA carries the owner's document: never public). */
  async publicDocument(id: LegalDocumentId): Promise<LegalDocumentDto> {
    if (id === 'dpa') throw notFound();
    const profile = await this.documents.profile(this.prisma.client);
    if (id === 'privacy' && !profile) throw notFound();
    const doc = this.documents.renderOrFail(id, profile);
    return { ...doc, contentHash: sha256Hex(doc.content), accepted: false };
  }

  /** New version of a document, or new profile data: accepted without a new license. */
  async accept(ctx: AccessContext, input: LegalAcceptData, meta: RequestMeta) {
    const ids = await this.prisma.client.$transaction(async (tx) => {
      const prepared = await this.writer.prepare(tx, input.acceptances);
      const stored = await this.writer.store(tx, ctx, meta, prepared, null);
      await this.audit.record(
        tx,
        { userId: ctx.userId, role: ctx.role },
        {
          action: 'CREATE',
          entity: 'legal_acceptance',
          entityId: stored[0] ?? null,
          after: {
            documents: prepared.docs.map((d) => ({
              documentId: d.doc.documentId,
              version: d.doc.version,
              sha256: d.hash,
            })),
          },
        },
        meta,
      );
      return stored;
    });
    await this.subscription.invalidate();
    this.mail.kick();
    return { acceptanceIds: ids, status: await this.subscription.status() };
  }

  async list(): Promise<LegalAcceptanceDto[]> {
    const rows = await this.prisma.client.legalAcceptance.findMany({
      orderBy: [{ acceptedAt: 'desc' }, { id: 'desc' }],
      take: 200,
      select: LIST_SELECT,
    });
    return rows.map((r) => {
      const p = r.profileSnapshot as { documentType?: string; documentNumber?: string };
      return {
        id: r.id,
        documentId: r.documentId as LegalDocumentId,
        title: LEGAL_TEMPLATES[r.documentId as LegalDocumentId]?.title ?? r.documentId,
        version: r.version,
        contentHash: r.contentSha256,
        acceptedAt: r.acceptedAt.toISOString(),
        acceptedBy: r.user,
        customerDocument: `${p.documentType ?? ''} ${maskDocument(p.documentNumber ?? '')}`.trim(),
      };
    });
  }

  /** Printable HTML of the exact accepted text (print to PDF from the browser). */
  async documentHtml(id: string): Promise<string> {
    const row = await this.prisma.client.legalAcceptance.findUnique({
      where: { id },
      select: { ...LIST_SELECT, content: true },
    });
    if (!row) throw notFound();
    const who = `${row.user.firstName} ${row.user.lastName}`;
    const at = row.acceptedAt.toISOString();
    const footer = [
      `Aceptado por ${who} el ${legalDate(at.slice(0, 10))} a las ${at.slice(11, 19)} (UTC).`,
      `Versión ${row.version} · SHA-256 del texto: ${row.contentSha256}`,
    ];
    return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="robots" content="noindex">
<title>${escapeHtml(LEGAL_TEMPLATES[row.documentId as LegalDocumentId]?.title ?? 'Documento')}</title>
<style>body{font-family:Arial,Helvetica,sans-serif;max-width:800px;margin:24px auto;padding:0 16px;color:#111;line-height:1.5}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:4px 8px;text-align:left;vertical-align:top}footer{margin-top:32px;border-top:1px solid #999;padding-top:8px;font-size:12px;color:#444;word-break:break-all}</style>
</head><body>
${legalMarkdownToHtml(row.content)}
<footer>${footer.map((l) => `<p>${escapeHtml(l)}</p>`).join('')}</footer>
</body></html>`;
  }
}
