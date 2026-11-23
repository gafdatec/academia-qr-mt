export const LEGAL_DOCUMENT_IDS = ['terms', 'dpa', 'privacy'] as const;
export type LegalDocumentId = (typeof LEGAL_DOCUMENT_IDS)[number];

/**
 * One legal document template (decision 37): Markdown with `{{variables}}` and
 * `{{#if company}}…{{else}}…{{/if}}` blocks (the only logic allowed). A new wording = a new
 * `version` and `effectiveFrom`; the lawyer reviews the template, never each academy's copy.
 */
export interface LegalTemplate {
  id: LegalDocumentId;
  title: string;
  /** "major.minor" (B18): greater than the previous version of the same document. */
  version: string;
  /**
   * YYYY-MM-DD shown as "Vigente desde". B18: a version is in force from this Lima date on
   * (a future date publishes it in advance as "próxima versión").
   */
  effectiveFrom: string;
  /** B18: what changed from the previous version, in plain Spanish (1–10 short lines). */
  changes: readonly string[];
  /** Accepted by the SYSTEM_ADMIN to activate a license (terms and DPA). */
  required: boolean;
  body: string;
}

/** A document filled with the academy data, as shown and accepted. */
export interface RenderedLegalDocument {
  documentId: LegalDocumentId;
  title: string;
  version: string;
  effectiveFrom: string;
  required: boolean;
  /** B18: what changed from the previous version. */
  changes: readonly string[];
  /** Markdown text that is accepted and hashed (SHA-256, hex). */
  content: string;
}

/** `GET /legal/preview` item and `GET /legal/:doc` body. */
export interface LegalDocumentDto extends RenderedLegalDocument {
  contentHash: string;
  /** The current profile already accepted this exact text. */
  accepted: boolean;
  /**
   * B18: newest version of this document accepted in this installation (any text), so the
   * screen can say "cambió de la versión 1.0 a 1.1" or "cambiaron los datos de la academia".
   * Always null on the public routes.
   */
  lastAcceptedVersion: string | null;
}

/** B18 · documents anyone can read (the DPA carries the owner's document: never public). */
export const PUBLIC_LEGAL_DOCUMENT_IDS = ['terms', 'privacy'] as const;
export type PublicLegalDocumentId = (typeof PUBLIC_LEGAL_DOCUMENT_IDS)[number];

/** B18 · web pages of the public documents (F23), also linked from the family emails. */
export const LEGAL_PAGE_PATHS: Readonly<Record<PublicLegalDocumentId, string>> = {
  terms: '/legal/terminos',
  privacy: '/legal/privacidad',
};

export const LEGAL_VERSION_STATUSES = ['CURRENT', 'PREVIOUS', 'UPCOMING'] as const;
export type LegalVersionStatus = (typeof LEGAL_VERSION_STATUSES)[number];

/** B18 · `GET /legal/:doc/versions` item (newest first). */
export interface LegalVersionDto {
  version: string;
  effectiveFrom: string;
  changes: readonly string[];
  status: LegalVersionStatus;
}

/** B18 · `GET /legal` item: what the login, the portal and the emails may link to. */
export interface LegalIndexItemDto {
  documentId: PublicLegalDocumentId;
  title: string;
  /** Web page (F23). */
  path: string;
  version: string;
  effectiveFrom: string;
  /** false = cannot be shown yet (privacy policy before the academy data exist). */
  available: boolean;
  /** A newer version already published with a future date. */
  upcoming: { version: string; effectiveFrom: string } | null;
}

export interface LegalAcceptanceDto {
  id: string;
  documentId: LegalDocumentId;
  title: string;
  version: string;
  contentHash: string;
  acceptedAt: string;
  acceptedBy: { id: string; firstName: string; lastName: string };
  /** Document of the academy at the time (masked). */
  customerDocument: string;
}
