import {
  LEGAL_PAGE_PATHS,
  type LegalDocumentDto,
  type LegalVersionDto,
  type LegalVersionStatus,
  type PublicLegalDocumentId,
} from '@alq/shared';
import { formatDate } from '@/lib/format';

/** F23 · Spanish (Peru) texts of the legal screens (B18), all pure. */

export const VERSION_STATUS_LABELS: Readonly<Record<LegalVersionStatus, string>> = {
  CURRENT: 'Vigente',
  PREVIOUS: 'Anterior',
  UPCOMING: 'Próxima',
};

export const VERSION_STATUS_TONES: Readonly<
  Record<LegalVersionStatus, 'success' | 'neutral' | 'warning'>
> = {
  CURRENT: 'success',
  PREVIOUS: 'neutral',
  UPCOMING: 'warning',
};

/** Same rule as the API `VersionPipe`: anything else is never sent. */
const VERSION = /^\d{1,3}\.\d{1,3}$/;

export function parseVersionParam(raw: string | null | undefined): string | null {
  return raw && VERSION.test(raw) ? raw : null;
}

/** `/legal/terminos` or `/legal/terminos?version=1.0`. */
export function legalPagePath(doc: PublicLegalDocumentId, version: string | null = null): string {
  const path = LEGAL_PAGE_PATHS[doc];
  return version ? `${path}?version=${encodeURIComponent(version)}` : path;
}

/** Line under the title of a published version. */
export function versionMeta(v: Pick<LegalVersionDto, 'version' | 'effectiveFrom' | 'status'>) {
  const date = formatDate(v.effectiveFrom);
  switch (v.status) {
    case 'CURRENT':
      return `Versión ${v.version} · vigente desde el ${date}`;
    case 'PREVIOUS':
      return `Versión ${v.version} · rigió desde el ${date} (ya no está vigente)`;
    case 'UPCOMING':
      return `Versión ${v.version} · regirá desde el ${date}`;
  }
}

export function upcomingNotice(v: Pick<LegalVersionDto, 'version' | 'effectiveFrom'>): string {
  return `Ya se publicó la versión ${v.version}, que regirá desde el ${formatDate(v.effectiveFrom)}.`;
}

export type ChangeKind = 'first' | 'new-version' | 'new-data';

/**
 * Why a document waits for the SYSTEM_ADMIN (`lastAcceptedVersion` of B18): never accepted in
 * this installation, a new version, or the same version filled with new academy data.
 */
export function changeKind(doc: Pick<LegalDocumentDto, 'version' | 'lastAcceptedVersion'>) {
  if (doc.lastAcceptedVersion === null) return 'first' as const;
  return doc.lastAcceptedVersion === doc.version ? ('new-data' as const) : ('new-version' as const);
}

export function changeText(doc: Pick<LegalDocumentDto, 'version' | 'lastAcceptedVersion'>) {
  switch (changeKind(doc)) {
    case 'first':
      return 'Todavía no se aceptó en esta instalación.';
    case 'new-version':
      return `Cambió de la versión ${doc.lastAcceptedVersion} a la ${doc.version}.`;
    case 'new-data':
      return 'Cambiaron los datos de tu academia: el texto se actualizó con ellos.';
  }
}

/** Title of the mandatory dialog: the strongest reason among the pending documents. */
export function updateDialogTitle(docs: readonly LegalDocumentDto[]): string {
  const kinds = new Set(docs.map(changeKind));
  if (kinds.has('new-version')) return 'Hay una nueva versión de los documentos';
  if (kinds.has('new-data')) return 'Revisa los documentos con los datos nuevos';
  return 'Acepta los documentos del servicio';
}

export function deadlineText(deadline: string | null, today: string): string {
  if (deadline === null) return 'Acéptalos para seguir usando el sistema sin interrupciones.';
  if (deadline < today) {
    return 'Venció el plazo para aceptarlos: el personal no puede usar el sistema hasta que se acepten.';
  }
  return `Tienes hasta el ${formatDate(deadline)} para aceptarlos. Después, el personal no podrá usar el sistema hasta que se acepten.`;
}

/** What "Revisar después" postpones: a different set of texts opens the dialog again. */
export function pendingSignature(docs: readonly LegalDocumentDto[]): string {
  return docs
    .filter((d) => !d.accepted)
    .map((d) => `${d.documentId}@${d.version}:${d.contentHash}`)
    .sort()
    .join('|');
}
