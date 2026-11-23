'use client';

import type { LegalAcceptanceInput, LegalDocumentDto, LegalDocumentId } from '@alq/shared';
import { CircleCheck } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { changeKind, changeText } from '@/lib/legal/labels';
import { LegalDocumentText, legalDocumentMeta } from './legal-document-view';

export type LegalChecks = Partial<Record<LegalDocumentId, boolean>>;

/** Documents whose current text was not accepted yet (each needs its checkbox). */
export function pendingDocuments(docs: readonly LegalDocumentDto[]): LegalDocumentDto[] {
  return docs.filter((d) => !d.accepted);
}

export function allChecked(docs: readonly LegalDocumentDto[], checks: LegalChecks): boolean {
  return pendingDocuments(docs).every((d) => checks[d.documentId] === true);
}

/** What the API stores: id, version and the SHA-256 of the exact text that was shown. */
export function toAcceptances(
  docs: readonly LegalDocumentDto[],
  checks: LegalChecks,
): LegalAcceptanceInput[] {
  return pendingDocuments(docs)
    .filter((d) => checks[d.documentId] === true)
    .map((d) => ({ documentId: d.documentId, version: d.version, contentHash: d.contentHash }));
}

/**
 * F22 · the documents filled with the academy data, each with its "He leído y acepto"
 * (decision 37). Documents already accepted with this exact text are only listed.
 */
export function LegalAcceptanceFields({
  docs,
  checks,
  onChange,
  disabled,
}: {
  docs: readonly LegalDocumentDto[];
  checks: LegalChecks;
  onChange: (next: LegalChecks) => void;
  disabled?: boolean;
}) {
  const pending = pendingDocuments(docs);
  const accepted = docs.filter((d) => d.accepted);
  return (
    <div className="space-y-5">
      {pending.map((doc) => (
        <section key={doc.documentId} className="space-y-2" aria-label={doc.title}>
          <div>
            <h3 className="font-semibold text-heading">{doc.title}</h3>
            <p className="text-xs text-muted">
              {legalDocumentMeta(doc)}
              {doc.required ? '' : ' · se publica como la política de tu academia'}
            </p>
            <LegalChangeNote doc={doc} />
          </div>
          <LegalDocumentText doc={doc} />
          <Checkbox
            label={`He leído y acepto: ${doc.title}`}
            checked={checks[doc.documentId] === true}
            disabled={disabled}
            onChange={(event) => onChange({ ...checks, [doc.documentId]: event.target.checked })}
          />
        </section>
      ))}
      {accepted.length > 0 ? (
        <ul className="space-y-1 text-sm text-muted">
          {accepted.map((doc) => (
            <li key={doc.documentId} className="flex items-center gap-2">
              <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-success" />
              {doc.title}: ya aceptado ({legalDocumentMeta(doc)}).
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * F23 · why this document waits (B18 `lastAcceptedVersion`): first acceptance, a new version
 * with its "qué cambió" lines, or the same version filled with new academy data.
 */
export function LegalChangeNote({ doc }: { doc: LegalDocumentDto }) {
  const kind = changeKind(doc);
  return (
    <div className="mt-1 text-sm text-ink">
      <p className="font-medium">{changeText(doc)}</p>
      {kind === 'new-version' ? (
        <>
          <p className="mt-1 text-xs font-semibold text-heading">Qué cambió</p>
          <ul className="list-disc pl-5 text-sm">
            {doc.changes.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
