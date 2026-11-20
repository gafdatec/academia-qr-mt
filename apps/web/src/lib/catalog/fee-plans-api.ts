'use client';

import type { FeePlanCreateInput, FeePlanDto, FeePlanUpdateInput, Page } from '@alq/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { useActiveSite } from '@/lib/site/site-context';
import { OPTIONS_PAGE_SIZE } from './groups-api';
import { refreshCatalog } from './refresh';

export const FEE_PLANS_PAGE_SIZE = 25;

export interface FeePlansListParams {
  q: string;
  state: 'active' | 'inactive' | 'all';
  page: number;
  /** F19 · rows per page (25 / 50 / 100, API max 100); default FEE_PLANS_PAGE_SIZE. */
  pageSize?: number;
}

/** `GET /fee-plans` query string (B7 `FeePlanListQuerySchema`). */
export function feePlansListPath(params: FeePlansListParams): string {
  const query = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize ?? FEE_PLANS_PAGE_SIZE),
    state: params.state,
  });
  const q = params.q.trim().slice(0, 80);
  if (q) query.set('q', q);
  return `/fee-plans?${query.toString()}`;
}

/** Fee plans of the active site (`x-site-id`; "all" = every site in scope). */
export function useFeePlansList(params: FeePlansListParams) {
  const { siteId } = useActiveSite();
  return useQuery({
    queryKey: queryKeys.feePlans.list(siteId, params),
    queryFn: ({ signal }) =>
      apiFetch<Page<FeePlanDto>>(feePlansListPath(params), {
        signal,
        siteId: siteId ?? undefined,
      }),
    placeholderData: keepPreviousData,
  });
}

/** Active plans of ONE site (the student's), for the enroll and change-plan dialogs. */
export function useFeePlanOptions(siteId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.feePlans.options(siteId),
    queryFn: ({ signal }) =>
      apiFetch<Page<FeePlanDto>>(`/fee-plans?page=1&pageSize=${OPTIONS_PAGE_SIZE}&state=active`, {
        signal,
        siteId,
      }),
    enabled,
  });
}

function usePlanMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => refreshCatalog(client) });
}

/** The site goes in the body (never in `x-site-id`). */
export function useCreateFeePlan() {
  return usePlanMutation((input: FeePlanCreateInput) =>
    apiFetch<FeePlanDto>('/fee-plans', { method: 'POST', body: input }),
  );
}

/** Also archives (`isActive: false`) and reactivates: there is no DELETE for plans. */
export function useUpdateFeePlan() {
  return usePlanMutation(({ id, input }: { id: string; input: FeePlanUpdateInput }) =>
    apiFetch<FeePlanDto>(`/fee-plans/${encodeURIComponent(id)}`, { method: 'PATCH', body: input }),
  );
}
