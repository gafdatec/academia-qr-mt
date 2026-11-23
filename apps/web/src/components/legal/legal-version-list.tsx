'use client';

import type { LegalVersionDto, PublicLegalDocumentId } from '@alq/shared';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { formatDate } from '@/lib/format';
import { legalPagePath, VERSION_STATUS_LABELS, VERSION_STATUS_TONES } from '@/lib/legal/labels';
import { cn } from '@/lib/utils';

/** Link to a version: the one in force keeps the plain page address (the one emails link). */
export function versionHref(doc: PublicLegalDocumentId, v: LegalVersionDto): string {
  return legalPagePath(doc, v.status === 'CURRENT' ? null : v.version);
}

/**
 * F23 · every published version of a public document, newest first (B18
 * `GET /legal/:doc/versions`): the one in force, the previous ones and an upcoming one.
 */
export function LegalVersionList({
  documentId,
  versions,
  shown,
  onSelect,
}: {
  documentId: PublicLegalDocumentId;
  versions: readonly LegalVersionDto[];
  /** Version on screen. */
  shown: string | null;
  onSelect: (version: string | null) => void;
}) {
  return (
    <section aria-labelledby="legal-versions" className="space-y-3">
      <h2 id="legal-versions" className="font-bold text-heading">
        Versiones
      </h2>
      <ul className="space-y-2">
        {versions.map((v) => {
          const current = v.version === shown;
          return (
            <li key={v.version}>
              <Link
                href={versionHref(documentId, v)}
                aria-current={current ? 'page' : undefined}
                onClick={() => onSelect(v.status === 'CURRENT' ? null : v.version)}
                className={cn(
                  'flex min-h-11 flex-col gap-1 rounded-lg border px-3 py-2 text-sm',
                  current
                    ? 'border-heading bg-accent-soft text-heading'
                    : 'border-line text-ink hover:border-field hover:bg-mist/60',
                )}
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-heading">Versión {v.version}</span>
                  <Badge tone={VERSION_STATUS_TONES[v.status]}>
                    {VERSION_STATUS_LABELS[v.status]}
                  </Badge>
                </span>
                <span className="text-xs text-muted">
                  {v.status === 'UPCOMING' ? 'Regirá desde el ' : 'Desde el '}
                  {formatDate(v.effectiveFrom)}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
