'use client';

import type { RetentionUpcomingDto } from '@alq/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';

export const RETENTION_PAGE_SIZE = 25;

export interface RetentionListParams {
  /** Active site of the selector (`x-site-id`); null = every site. */
  siteId: string | null;
  page: number;
  pageSize?: number;
}

export function retentionListPath(params: RetentionListParams): string {
  const query = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize ?? RETENTION_PAGE_SIZE),
  });
  return `/retention/upcoming?${query.toString()}`;
}

/** `GET /retention/upcoming` (SYSTEM_ADMIN / GENERAL_ADMIN), in the order the job handles them. */
export function useRetentionUpcoming(params: RetentionListParams) {
  return useQuery({
    queryKey: queryKeys.retention.list(params),
    queryFn: ({ signal }) =>
      apiFetch<RetentionUpcomingDto>(retentionListPath(params), {
        signal,
        siteId: params.siteId ?? undefined,
      }),
    placeholderData: keepPreviousData,
  });
}
