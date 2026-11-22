import { type LegalDocumentDto, legalMarkdownToHtml } from '@alq/shared';
import { useMemo } from 'react';
import { formatDate } from '@/lib/format';

/**
 * F22 · one legal document filled with the academy data, as the SYSTEM_ADMIN accepts it.
 * `legalMarkdownToHtml` escapes every value before adding its few tags (headings, bold, lists,
 * tables), so the academy's own data can never inject markup.
 */
export function LegalDocumentText({ doc }: { doc: LegalDocumentDto }) {
  const html = useMemo(() => legalMarkdownToHtml(doc.content), [doc.content]);
  return (
    <div
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable box must be reachable by keyboard to read it (WCAG 2.1.1)
      tabIndex={0}
      role="document"
      aria-label={doc.title}
      className="max-h-72 overflow-y-auto rounded-lg border border-line bg-mist/60 p-4 text-sm leading-relaxed text-ink focus:outline-2 focus:outline-focus [&_h1]:text-base [&_h1]:font-bold [&_h1]:text-heading [&_h2]:mt-4 [&_h2]:font-bold [&_h2]:text-heading [&_h3]:mt-3 [&_h3]:font-semibold [&_h3]:text-heading [&_li]:ml-5 [&_li]:list-disc [&_p]:mt-2 [&_table]:mt-2 [&_table]:w-full [&_td]:border [&_td]:border-line [&_td]:p-1.5 [&_th]:border [&_th]:border-line [&_th]:p-1.5 [&_th]:text-left [&_ul]:mt-2"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: legalMarkdownToHtml escapes all text first (shared, tested in legal.spec.ts)
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export function legalDocumentMeta(doc: Pick<LegalDocumentDto, 'version' | 'effectiveFrom'>) {
  return `Versión ${doc.version} · vigente desde el ${formatDate(doc.effectiveFrom)}`;
}
