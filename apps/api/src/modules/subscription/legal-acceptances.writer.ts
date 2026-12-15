import type { Prisma } from '@alq/database';
import {
  API_PREFIX,
  LEGAL_DOCUMENT_IDS,
  type LegalAcceptanceInput,
  type LegalProfileData,
  maskDocument,
  type RenderedLegalDocument,
} from '@alq/shared';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { MailService } from '../../infra/mail/mail.service.js';
import { academyName } from '../../infra/prisma/academy-name.js';
import { academyUrl } from '../../infra/prisma/academy-url.js';
import { LegalDocumentsService, sha256Hex } from './legal-documents.service.js';

type Tx = Prisma.TransactionClient;

export interface PreparedAcceptances {
  profile: LegalProfileData;
  docs: { doc: RenderedLegalDocument; hash: string }[];
}

/**
 * Validates and stores the acceptance of the legal documents (decision 37): the server renders
 * the documents again, compares their SHA-256 with what the screen showed and keeps an exact,
 * append-only copy. The proof email is queued in the same transaction (AGENTS rule 6).
 */
@Injectable()
export class LegalAcceptancesWriter {
  constructor(
    private readonly legal: LegalDocumentsService,
    private readonly mail: MailService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async prepare(tx: Tx, inputs: LegalAcceptanceInput[]): Promise<PreparedAcceptances> {
    const profile = await this.legal.profile(tx);
    if (!profile) {
      throw new AppException(HttpStatus.CONFLICT, 'ACADEMY_PROFILE_REQUIRED', {
        detail: 'Complete the billing and contract data of the academy first.',
      });
    }
    const current = LEGAL_DOCUMENT_IDS.map((id) => {
      const doc = this.legal.renderOrFail(id, profile);
      return { doc, hash: sha256Hex(doc.content) };
    });
    const accepted = await tx.legalAcceptance.findMany({
      where: { contentSha256: { in: current.map((c) => c.hash) } },
      select: { contentSha256: true },
    });
    const done = new Set(accepted.map((a) => a.contentSha256));
    const docs: PreparedAcceptances['docs'] = [];
    for (const input of inputs) {
      const c = current.find((x) => x.doc.documentId === input.documentId);
      if (!c || c.doc.version !== input.version || c.hash !== input.contentHash) {
        throw new AppException(HttpStatus.CONFLICT, 'LEGAL_DOCUMENT_CHANGED', {
          detail: 'A document changed since it was shown: read it again before accepting.',
          extensions: { documentId: input.documentId },
        });
      }
      docs.push(c);
    }
    const missing = current
      .filter((c) => c.doc.required && !done.has(c.hash))
      .filter((c) => !inputs.some((i) => i.documentId === c.doc.documentId))
      .map((c) => c.doc.documentId);
    if (missing.length > 0) {
      throw new AppException(HttpStatus.CONFLICT, 'LEGAL_ACCEPTANCE_REQUIRED', {
        detail: 'Accept the terms of service and the data processing agreement.',
        extensions: { missing },
      });
    }
    return { profile, docs };
  }

  async store(
    tx: Tx,
    ctx: AccessContext,
    meta: RequestMeta,
    prepared: PreparedAcceptances,
    licenseRowId: string | null,
  ): Promise<string[]> {
    const { profile } = prepared;
    const snapshot = { ...profile } as unknown as Prisma.InputJsonValue;
    const salt = this.config.INSTANCE_ID;
    const ids: string[] = [];
    for (const { doc, hash } of prepared.docs) {
      const row = await tx.legalAcceptance.create({
        data: {
          documentId: doc.documentId,
          version: doc.version,
          contentSha256: hash,
          content: doc.content,
          profileSnapshot: snapshot,
          userId: ctx.userId,
          licenseId: licenseRowId,
          ipSha256: meta.ip ? sha256Hex(`${salt}|${meta.ip}`) : null,
          userAgentSha256: meta.userAgent ? sha256Hex(meta.userAgent) : null,
        },
        select: { id: true, acceptedAt: true },
      });
      ids.push(row.id);
    }
    if (ids.length > 0) await this.queueProof(tx, ctx, prepared, ids);
    return ids;
  }

  private async queueProof(
    tx: Tx,
    ctx: AccessContext,
    prepared: PreparedAcceptances,
    ids: string[],
  ): Promise<void> {
    if (!this.mail.isEnabled('LEGAL_ACCEPTANCE')) return;
    const user = await tx.user.findUniqueOrThrow({
      where: { id: ctx.userId },
      select: { firstName: true, lastName: true },
    });
    const { profile } = prepared;
    const payload = {
      academyName: academyName(this.config),
      legalName: profile.legalName,
      customerDocument: `${profile.documentType} ${maskDocument(profile.documentNumber)}`,
      acceptedBy: `${user.firstName} ${user.lastName}`,
      acceptedAt: new Date().toISOString(),
      documents: prepared.docs.map(({ doc, hash }, i) => ({
        title: doc.title,
        version: doc.version,
        sha256: hash,
        url: new URL(`${API_PREFIX}/legal/acceptances/${ids[i]}/document`, academyUrl(this.config))
          .href,
      })),
    };
    const to = [
      { email: profile.email, name: profile.legalName, who: 'academy' },
      ...(this.config.SALES_CONTACT_EMAIL
        ? [{ email: this.config.SALES_CONTACT_EMAIL, name: 'Gafda E.I.R.L.', who: 'gafda' }]
        : []),
    ];
    await tx.emailOutbox.createMany({
      data: to.map((r) => ({
        template: 'LEGAL_ACCEPTANCE' as const,
        toEmail: r.email,
        toName: r.name.slice(0, 160),
        subject: `Constancia de aceptación de documentos – ${academyName(this.config)}`.slice(
          0,
          200,
        ),
        payload,
        idempotencyKey: `legal-acceptance:${ids[0]}:${r.who}`,
        relatedEntity: 'legal_acceptance',
        relatedId: ids[0],
      })),
      skipDuplicates: true,
    });
  }
}
