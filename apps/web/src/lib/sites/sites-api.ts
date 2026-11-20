'use client';

import type { Page, SiteCreateInput, SiteDto, SiteStatus, SiteUpdateInput } from '@alq/shared';
import {
  keepPreviousData,
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';

export const SITES_PAGE_SIZE = 25;
/** The academy has a handful of sites: one page is the whole catalogue for pickers. */
export const SITE_OPTIONS_PAGE_SIZE = 100;

export interface SitesListParams {
  q: string;
  status: SiteStatus | 'ALL';
  /** Only honoured by the API for SYSTEM_ADMIN. */
  includeDeleted: boolean;
  page: number;
  /** F19 · rows per page (25 / 50 / 100, API max 100); default SITES_PAGE_SIZE. */
  pageSize?: number;
}

/** `GET /sites` query string (B5 `SiteListQuerySchema`). */
export function sitesListPath(params: SitesListParams): string {
  const query = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize ?? SITES_PAGE_SIZE),
  });
  const q = params.q.trim().slice(0, 80);
  if (q) query.set('q', q);
  if (params.status !== 'ALL') query.set('status', params.status);
  if (params.includeDeleted) query.set('includeDeleted', 'true');
  return `/sites?${query.toString()}`;
}

export function useSitesList(params: SitesListParams) {
  return useQuery({
    queryKey: queryKeys.sites.list(params),
    queryFn: ({ signal }) => apiFetch<Page<SiteDto>>(sitesListPath(params), { signal }),
    placeholderData: keepPreviousData,
  });
}

/** Every non-deleted site the caller can see (user form, filters). */
export function useSiteOptions(enabled = true) {
  return useQuery({
    queryKey: queryKeys.sites.options,
    queryFn: ({ signal }) =>
      apiFetch<Page<SiteDto>>(`/sites?page=1&pageSize=${SITE_OPTIONS_PAGE_SIZE}`, { signal }),
    select: (page) => page.items,
    enabled,
  });
}

/**
 * After any site change: the lists, the users (their rows show site names) and `/me`, whose
 * `sites` feed the site selector (SYSTEM/GENERAL see every active site).
 */
function refreshAfterSiteChange(client: QueryClient): Promise<unknown> {
  return Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.sites.all }),
    client.invalidateQueries({ queryKey: queryKeys.users.all }),
    client.invalidateQueries({ queryKey: queryKeys.me }),
  ]);
}

export function useCreateSite() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: SiteCreateInput) =>
      apiFetch<SiteDto>('/sites', { method: 'POST', body: input }),
    onSuccess: () => refreshAfterSiteChange(client),
  });
}

export function useUpdateSite() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: SiteUpdateInput }) =>
      apiFetch<SiteDto>(`/sites/${encodeURIComponent(id)}`, { method: 'PATCH', body: input }),
    onSuccess: () => refreshAfterSiteChange(client),
  });
}

export function useDeleteSite() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<void>(`/sites/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: () => refreshAfterSiteChange(client),
  });
}

export function useRestoreSite() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<SiteDto>(`/sites/${encodeURIComponent(id)}/restore`, { method: 'POST' }),
    onSuccess: () => refreshAfterSiteChange(client),
  });
}
