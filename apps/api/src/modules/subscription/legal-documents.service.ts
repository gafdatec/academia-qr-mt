import { createHash } from 'node:crypto';
import { type PrismaClient, requireAcademyId } from '@alq/database';
import {
  addDaysIso,
  currentLegalTemplate,
  LEGAL_ACCEPTANCE_DAYS,
  LEGAL_DOCUMENT_IDS,
  type LegalCatalog,
  type LegalDocumentDto,
  type LegalDocumentId,
  type LegalParams,
  type LegalProfileData,
  LegalRenderError,
  type LegalTemplate,
  legalVariables,
  limaToday,
  type RenderedLegalDocument,
  renderLegal,
} from '@alq/shared';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';
import { Clock } from '../../infra/clock/clock.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { academyName } from '../../infra/prisma/academy-name.js';
import { LEGAL_CATALOG_TOKEN, LEGAL_PARAMS_TOKEN } from './legal.tokens.js';
import { acceptableSince, firstSeenDates } from './legal-publications.js';

type Db = Pick<
  PrismaClient,
  '$queryRaw' | 'academyProfile' | 'legalAcceptance' | 'legalPublication'
>;

export const sha256Hex = (text: string): string => createHash('sha256').update(text).digest('hex');

export interface LegalPending {
  pending: boolean;
  /** Lima date until which the documents may still be accepted (null when nothing is pending). */
  deadline: string | null;
}

/**
 * Fills the legal templates with the academy profile and Gafda's values (decision 37). The
 * values come through {@link LEGAL_PARAMS_TOKEN} and the versions through
 * {@link LEGAL_CATALOG_TOKEN} (B18: the version in force on the Lima date of the Clock), so
 * tests can provide their own.
 */
@Injectable()
export class LegalDocumentsService {
  private readonly required: LegalDocumentId[];

  constructor(
    @Inject(LEGAL_PARAMS_TOKEN) private readonly params: LegalParams,
    @Inject(LEGAL_CATALOG_TOKEN) readonly catalog: LegalCatalog,
    private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    this.required = LEGAL_DOCUMENT_IDS.filter((id) => this.template(id).required);
  }

  today(): string {
    return limaToday(this.clock.now());
  }

  /** B18: the version in force today. */
  template(id: LegalDocumentId): LegalTemplate {
    return currentLegalTemplate(this.catalog, id, this.today());
  }

  async profile(db: Db): Promise<(LegalProfileData & { updatedAt: Date }) | null> {
    return db.academyProfile.findUnique({
      where: { academyId: requireAcademyId() },
      select: {
        customerType: true,
        legalName: true,
        documentType: true,
        documentNumber: true,
        address: true,
        representativeName: true,
        representativeDocumentType: true,
        representativeDocumentNumber: true,
        email: true,
        phone: true,
        updatedAt: true,
      },
    });
  }

  /** Throws {@link LegalRenderError} (no profile, or Gafda's values still pending). */
  render(
    id: LegalDocumentId,
    profile: LegalProfileData | null,
    template: LegalTemplate = this.template(id),
  ): RenderedLegalDocument {
    return renderLegal(template, legalVariables(profile, this.params, academyName(this.config)));
  }

  /** Same as {@link render}, as an API error: 409 without profile, 503 with pending values. */
  renderOrFail(
    id: LegalDocumentId,
    profile: LegalProfileData | null,
    template?: LegalTemplate,
  ): RenderedLegalDocument {
    try {
      return this.render(id, profile, template);
    } catch (error) {
      throw toAppException(error);
    }
  }

  /** The three documents filled for the screen, with their hash and whether already accepted. */
  async preview(db: Db): Promise<LegalDocumentDto[]> {
    const profile = await this.profile(db);
    const docs = LEGAL_DOCUMENT_IDS.map((id) => this.renderOrFail(id, profile));
    const hashes = docs.map((d) => sha256Hex(d.content));
    const accepted = await db.legalAcceptance.findMany({
      where: { contentSha256: { in: hashes } },
      select: { contentSha256: true },
    });
    const done = new Set(accepted.map((a) => a.contentSha256));
    // B18: newest accepted version of each document (any text), for "cambió de 1.0 a 1.1".
    const last = await db.legalAcceptance.findMany({
      distinct: ['documentId'],
      orderBy: [{ documentId: 'asc' }, { acceptedAt: 'desc' }],
      select: { documentId: true, version: true },
    });
    const lastVersion = new Map(last.map((a) => [a.documentId, a.version]));
    return docs.map((d, i) => ({
      ...d,
      contentHash: hashes[i] ?? '',
      accepted: done.has(hashes[i] ?? ''),
      lastAcceptedVersion: lastVersion.get(d.documentId) ?? null,
    }));
  }

  /**
   * Required documents (terms, DPA) whose current text was never accepted. Only Gafda's
   * pending values make the text impossible to render: then nothing is pending (nobody could
   * accept it). Deadline = newest of (when each version became acceptable here, first license,
   * last profile change) + 14. B18: a version counts from its `effectiveFrom` or from the day
   * this installation first served it, whichever is later (`legal_publications`).
   */
  async pending(db: Db, firstActivation: Date | null): Promise<LegalPending> {
    if (!firstActivation) return { pending: false, deadline: null };
    const profile = await this.profile(db);
    const hashes: string[] = [];
    for (const id of this.required) {
      try {
        hashes.push(sha256Hex(this.render(id, profile).content));
      } catch (error) {
        if (!(error instanceof LegalRenderError)) throw error;
        if (error.missing.some((m) => !m.startsWith('academy.'))) {
          return { pending: false, deadline: null };
        }
      }
    }
    if (profile && hashes.length === this.required.length) {
      const found = await db.legalAcceptance.findMany({
        where: { contentSha256: { in: hashes } },
        select: { contentSha256: true },
        distinct: ['contentSha256'],
      });
      if (found.length === hashes.length) return { pending: false, deadline: null };
    }
    const today = this.today();
    const seen = await firstSeenDates(db);
    const since = [
      ...this.required.map((id) => acceptableSince(this.catalog, id, today, seen)),
      limaToday(firstActivation),
      ...(profile ? [limaToday(profile.updatedAt)] : []),
    ].sort();
    const from = since[since.length - 1] ?? limaToday(firstActivation);
    return { pending: true, deadline: addDaysIso(from, LEGAL_ACCEPTANCE_DAYS) };
  }
}

export function toAppException(error: unknown): unknown {
  if (!(error instanceof LegalRenderError)) return error;
  const gafda = error.missing.filter((m) => !m.startsWith('academy.'));
  if (gafda.length > 0) {
    return new AppException(HttpStatus.SERVICE_UNAVAILABLE, 'LEGAL_TEMPLATE_INCOMPLETE', {
      detail: 'Gafda has not completed the legal documents yet.',
      extensions: { missing: gafda },
    });
  }
  return new AppException(HttpStatus.CONFLICT, 'ACADEMY_PROFILE_REQUIRED', {
    detail: 'Complete the billing and contract data of the academy first.',
  });
}
