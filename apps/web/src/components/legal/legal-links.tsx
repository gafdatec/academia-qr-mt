import {
  LEGAL_PAGE_PATHS,
  PUBLIC_LEGAL_DOCUMENT_IDS,
  type PublicLegalDocumentId,
} from '@alq/shared';
import Link from 'next/link';
import { cn } from '@/lib/utils';

export const LEGAL_LINK_LABELS: Readonly<Record<PublicLegalDocumentId, string>> = {
  terms: 'Términos y condiciones',
  privacy: 'Política de privacidad',
};

/**
 * F23 · links to the public legal pages (B18 `LEGAL_PAGE_PATHS`): login and the other account
 * screens, the family portal and the legal pages themselves. Never the DPA (not public).
 */
export function LegalLinks({ className }: { className?: string }) {
  return (
    <nav
      aria-label="Documentos legales"
      className={cn('flex flex-wrap gap-x-5 text-sm text-muted', className)}
    >
      {PUBLIC_LEGAL_DOCUMENT_IDS.map((id) => (
        <Link
          key={id}
          href={LEGAL_PAGE_PATHS[id]}
          className="inline-flex min-h-9 items-center underline-offset-4 hover:text-heading hover:underline pointer-coarse:min-h-11"
        >
          {LEGAL_LINK_LABELS[id]}
        </Link>
      ))}
    </nav>
  );
}
