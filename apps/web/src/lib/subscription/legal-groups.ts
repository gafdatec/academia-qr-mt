import { LEGAL_DOCUMENT_IDS, type LegalAcceptanceDto } from '@alq/shared';

/** F36 · one document of "Documentos aceptados": the acceptance in force and the older ones. */
export interface LegalAcceptanceGroup {
  documentId: string;
  /** Newest acceptance of the document (the one in force). */
  current: LegalAcceptanceDto;
  /** Older acceptances, newest first (earlier versions or earlier billing data). */
  history: LegalAcceptanceDto[];
}

const newestFirst = (a: LegalAcceptanceDto, b: LegalAcceptanceDto) =>
  b.acceptedAt.localeCompare(a.acceptedAt) || b.id.localeCompare(a.id);

const order = (documentId: string) => {
  const i = (LEGAL_DOCUMENT_IDS as readonly string[]).indexOf(documentId);
  return i === -1 ? LEGAL_DOCUMENT_IDS.length : i;
};

/**
 * Groups the accepted documents by type (terms, data processing agreement, privacy policy; an
 * unknown type goes last). The API order is not trusted: each group is sorted newest first.
 */
export function groupAcceptances(
  acceptances: readonly LegalAcceptanceDto[],
): LegalAcceptanceGroup[] {
  const byDocument = new Map<string, LegalAcceptanceDto[]>();
  for (const a of acceptances) {
    const list = byDocument.get(a.documentId) ?? [];
    list.push(a);
    byDocument.set(a.documentId, list);
  }
  return [...byDocument.entries()]
    .sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b))
    .map(([documentId, list]) => {
      const [current, ...history] = [...list].sort(newestFirst);
      return { documentId, current: current as LegalAcceptanceDto, history };
    });
}
