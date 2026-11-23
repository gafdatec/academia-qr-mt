'use client';

import type { LegalDocumentDto, LegalVersionDto, PublicLegalDocumentId } from '@alq/shared';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';

/**
 * F23 · public legal documents (B18 `@Public()` routes, rate limited): anyone can read them,
 * with or without a session. A 404 is an answer (privacy policy before the academy data, or a
 * version that does not exist); the query client never retries 4xx.
 */
export function usePublicLegalVersions(doc: PublicLegalDocumentId) {
  return useQuery({
    queryKey: queryKeys.legal.versions(doc),
    queryFn: ({ signal }) => apiFetch<LegalVersionDto[]>(`/legal/${doc}/versions`, { signal }),
    staleTime: 5 * 60_000,
  });
}

/** `version` null = the one in force today. */
export function usePublicLegalDocument(
  doc: PublicLegalDocumentId,
  version: string | null,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.legal.document(doc, version),
    queryFn: ({ signal }) =>
      apiFetch<LegalDocumentDto>(
        version ? `/legal/${doc}/versions/${encodeURIComponent(version)}` : `/legal/${doc}`,
        { signal },
      ),
    staleTime: 5 * 60_000,
    enabled,
  });
}
