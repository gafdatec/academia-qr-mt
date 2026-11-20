'use client';

import {
  SEARCH_MAX_CHARS,
  SEARCH_MIN_CHARS,
  type SearchParams,
  type SearchResponse,
  searchTokens,
} from '@alq/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import { queryKeys } from '../query-keys';
import { useActiveSite } from '../site/site-context';

/** A query is sent only with 2–80 characters and at least one letter or digit (as the API). */
export function isSearchable(q: string): boolean {
  const trimmed = q.trim();
  return (
    trimmed.length >= SEARCH_MIN_CHARS &&
    trimmed.length <= SEARCH_MAX_CHARS &&
    searchTokens(trimmed).length > 0
  );
}

export function searchPath(params: SearchParams): string {
  return `/search?${new URLSearchParams({ q: params.q, kind: params.kind, status: params.status })}`;
}

/**
 * Smart search of students and guardians (`GET /search`, B12) in the active site scope:
 * `x-site-id` only with one site selected ("Todos los locales" = no header).
 */
export function useSmartSearch(params: SearchParams) {
  const { siteId } = useActiveSite();
  const q = params.q.trim();
  return useQuery({
    queryKey: queryKeys.search(siteId, { ...params, q }),
    queryFn: ({ signal }) =>
      apiFetch<SearchResponse>(searchPath({ ...params, q }), {
        siteId: siteId ?? undefined,
        signal,
      }),
    enabled: isSearchable(q),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
}
