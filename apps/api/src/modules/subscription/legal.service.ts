import {
  escapeHtml,
  findLegalVersion,
  LEGAL_PAGE_PATHS,
  LEGAL_TEMPLATES,
  type LegalAcceptanceDto,
  type LegalAcceptData,
  type LegalDocumentDto,
  type LegalDocumentId,
  type LegalIndexItemDto,
  type LegalVersionDto,
  legalDate,
  legalMarkdownToHtml,
  legalVersionList,
  maskDocument,
  PUBLIC_LEGAL_DOCUMENT_IDS,
  type PublicLegalDocumentId,
  upcomingLegalTemplate,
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

  /**
   * Public: terms and privacy policy (the DPA carries the owner's document: never public). B18:
   * `version` = any published version (previous, current or upcoming), filled with today's
   * academy data. The privacy policy is the academy's: 404 until its data exist.
   */
  async publicDocument(id: LegalDocumentId, version?: string): Promise<LegalDocumentDto> {
    if (id === 'dpa') throw notFound();
    const template =
      version === undefined
        ? this.documents.template(id)
        : findLegalVersion(this.documents.catalog, id, version);
    if (!template) throw notFound();
    const profile = await this.documents.profile(this.prisma.client);
    if (id === 'privacy' && !profile) throw notFound();
    const doc = this.documents.renderOrFail(id, profile, template);
    return {
      ...doc,
      contentHash: sha256Hex(doc.content),
      accepted: false,
      lastAcceptedVersion: null,
    };
  }

  /** B18 · public: versions of a public document, newest first. */
  async versions(id: LegalDocumentId): Promise<LegalVersionDto[]> {
    if (id === 'dpa') throw notFound();
    if (id === 'privacy' && !(await this.documents.profile(this.prisma.client))) throw notFound();
    return legalVersionList(this.documents.catalog, id, this.documents.today());
  }

  /** B18 · public: what the login, the portal and the emails can link to (F23). */
  async index(): Promise<LegalIndexItemDto[]> {
    const profile = await this.documents.profile(this.prisma.client);
    const today = this.documents.today();
    return PUBLIC_LEGAL_DOCUMENT_IDS.map((id: PublicLegalDocumentId) => {
      const t = this.documents.template(id);
      const next = upcomingLegalTemplate(this.documents.catalog, id, today);
      let available = id !== 'privacy' || profile !== null;
      try {
        if (available) this.documents.render(id, profile, t);
      } catch {
        available = false;
      }
      return {
        documentId: id,
        title: t.title,
        path: LEGAL_PAGE_PATHS[id],
        version: t.version,
        effectiveFrom: t.effectiveFrom,
        available,
        upcoming: next ? { version: next.version, effectiveFrom: next.effectiveFrom } : null,
      };
    });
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
        title: this.title(r.documentId, r.version),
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
<title>${escapeHtml(this.title(row.documentId, row.version))}</title>
<style>body{font-family:Arial,Helvetica,sans-serif;max-width:800px;margin:24px auto;padding:0 16px;color:#111;line-height:1.5}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:4px 8px;text-align:left;vertical-align:top}footer{margin-top:32px;border-top:1px solid #999;padding-top:8px;font-size:12px;color:#444;word-break:break-all}</style>
</head><body>
${legalMarkdownToHtml(row.content)}
<footer>${footer.map((l) => `<p>${escapeHtml(l)}</p>`).join('')}</footer>
</body></html>`;
  }

  /** Title of the accepted version (B18: titles may change between versions). */
  private title(documentId: string, version: string): string {
    const id = documentId as LegalDocumentId;
    if (!LEGAL_TEMPLATES[id]) return documentId;
    return (
      findLegalVersion(this.documents.catalog, id, version)?.title ?? LEGAL_TEMPLATES[id].title
    );
  }
}
