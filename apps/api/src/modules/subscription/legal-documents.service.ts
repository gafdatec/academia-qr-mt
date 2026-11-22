import { createHash } from 'node:crypto';
import type { PrismaClient } from '@alq/database';
import {
  addDaysIso,
  BRAND,
  LEGAL_ACCEPTANCE_DAYS,
  LEGAL_DOCUMENT_IDS,
  LEGAL_TEMPLATES,
  type LegalDocumentDto,
  type LegalDocumentId,
  type LegalParams,
  type LegalProfileData,
  LegalRenderError,
  legalVariables,
  limaToday,
  type RenderedLegalDocument,
  renderLegal,
} from '@alq/shared';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';
import { LEGAL_PARAMS_TOKEN } from './legal.tokens.js';

type Db = Pick<PrismaClient, 'academyProfile' | 'legalAcceptance'>;

export const sha256Hex = (text: string): string => createHash('sha256').update(text).digest('hex');

export interface LegalPending {
  pending: boolean;
  /** Lima date until which the documents may still be accepted (null when nothing is pending). */
  deadline: string | null;
}

const REQUIRED = LEGAL_DOCUMENT_IDS.filter((id) => LEGAL_TEMPLATES[id].required);

/**
 * Fills the legal templates with the academy profile and Gafda's values (decision 37). The
 * values come through {@link LEGAL_PARAMS_TOKEN} so tests can provide a complete set.
 */
@Injectable()
export class LegalDocumentsService {
  constructor(@Inject(LEGAL_PARAMS_TOKEN) private readonly params: LegalParams) {}

  async profile(db: Db): Promise<(LegalProfileData & { updatedAt: Date }) | null> {
    return db.academyProfile.findUnique({
      where: { id: 1 },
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
  render(id: LegalDocumentId, profile: LegalProfileData | null): RenderedLegalDocument {
    return renderLegal(LEGAL_TEMPLATES[id], legalVariables(profile, this.params, BRAND.name));
  }

  /** Same as {@link render}, as an API error: 409 without profile, 503 with pending values. */
  renderOrFail(id: LegalDocumentId, profile: LegalProfileData | null): RenderedLegalDocument {
    try {
      return this.render(id, profile);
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
    return docs.map((d, i) => ({
      ...d,
      contentHash: hashes[i] ?? '',
      accepted: done.has(hashes[i] ?? ''),
    }));
  }

  /**
   * Required documents (terms, DPA) whose current text was never accepted. Only Gafda's
   * pending values make the text impossible to render: then nothing is pending (nobody could
   * accept it). Deadline = newest of (effective date, first license, last profile change) + 14.
   */
  async pending(db: Db, firstActivation: Date | null): Promise<LegalPending> {
    if (!firstActivation) return { pending: false, deadline: null };
    const profile = await this.profile(db);
    const hashes: string[] = [];
    for (const id of REQUIRED) {
      try {
        hashes.push(sha256Hex(this.render(id, profile).content));
      } catch (error) {
        if (!(error instanceof LegalRenderError)) throw error;
        if (error.missing.some((m) => !m.startsWith('academy.'))) {
          return { pending: false, deadline: null };
        }
      }
    }
    if (profile && hashes.length === REQUIRED.length) {
      const found = await db.legalAcceptance.findMany({
        where: { contentSha256: { in: hashes } },
        select: { contentSha256: true },
        distinct: ['contentSha256'],
      });
      if (found.length === hashes.length) return { pending: false, deadline: null };
    }
    const since = [
      ...REQUIRED.map((id) => LEGAL_TEMPLATES[id].effectiveFrom),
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
