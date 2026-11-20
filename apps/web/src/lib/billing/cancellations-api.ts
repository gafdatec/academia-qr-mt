'use client';

import type {
  ClassCancellationCreateData,
  ClassCancellationDto,
  ClassCancellationRevokeData,
  Page,
} from '@alq/shared';
import {
  keepPreviousData,
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { refreshAttendance } from '@/lib/attendance/attendance-api';
import { queryKeys } from '@/lib/query-keys';
import { useActiveSite } from '@/lib/site/site-context';

export const CANCELLATIONS_PAGE_SIZE = 25;

export interface CancellationsListParams {
  /** '' = every group of the site. */
  groupId: string;
  includeRevoked: boolean;
  page: number;
  /** F19 · rows per page (25 / 50 / 100, API max 100); default CANCELLATIONS_PAGE_SIZE. */
  pageSize?: number;
}

/** `GET /class-cancellations` query string (B10 `ClassCancellationListQuerySchema`). */
export function cancellationsListPath(params: CancellationsListParams): string {
  const query = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize ?? CANCELLATIONS_PAGE_SIZE),
  });
  if (params.groupId) query.set('groupId', params.groupId);
  if (params.includeRevoked) query.set('includeRevoked', 'true');
  return `/class-cancellations?${query.toString()}`;
}

/** Cancellations of the active site (`x-site-id`; "all" = every site in scope). */
export function useCancellationsList(params: CancellationsListParams) {
  const { siteId } = useActiveSite();
  return useQuery({
    queryKey: queryKeys.cancellations.list(siteId, params),
    queryFn: ({ signal }) =>
      apiFetch<Page<ClassCancellationDto>>(cancellationsListPath(params), {
        signal,
        siteId: siteId ?? undefined,
      }),
    placeholderData: keepPreviousData,
  });
}

/** A cancellation grants or revokes makeup credits: refresh lists and attendance data. */
export function refreshCancellations(client: QueryClient): Promise<unknown> {
  return Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.cancellations.all }),
    refreshAttendance(client),
  ]);
}

/** No `x-site-id`: the group's site applies (the API checks the scope). */
export function useCancelClass() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ClassCancellationCreateData) =>
      apiFetch<ClassCancellationDto>('/class-cancellations', { method: 'POST', body: input }),
    onSuccess: () => refreshCancellations(client),
  });
}

export function useRevokeCancellation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: ClassCancellationRevokeData }) =>
      apiFetch<ClassCancellationDto>(`/class-cancellations/${encodeURIComponent(id)}/revoke`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => refreshCancellations(client),
  });
}
