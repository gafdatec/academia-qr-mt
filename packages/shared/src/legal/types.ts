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
  version: string;
  /** YYYY-MM-DD shown as "Vigente desde". */
  effectiveFrom: string;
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
  /** Markdown text that is accepted and hashed (SHA-256, hex). */
  content: string;
}

/** `GET /legal/preview` item and `GET /legal/:doc` body. */
export interface LegalDocumentDto extends RenderedLegalDocument {
  contentHash: string;
  /** The current profile already accepted this exact text. */
  accepted: boolean;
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
