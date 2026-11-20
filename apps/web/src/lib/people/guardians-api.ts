'use client';

import type {
  DocumentTypeName,
  GuardianDto,
  GuardianLookupResponse,
  GuardianUpdateInput,
  Page,
} from '@alq/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { useActiveSite } from '@/lib/site/site-context';
import { refreshPeople } from './refresh';

export const GUARDIANS_PAGE_SIZE = 25;

export interface GuardiansListParams {
  q: string;
  /** Only honoured by the API for SYSTEM_ADMIN. */
  includeDeleted: boolean;
  page: number;
  /** F18 · rows per page (25 / 50 / 100); default GUARDIANS_PAGE_SIZE. */
  pageSize?: number;
  /** F17 · only guardians without the data consent (loaded from the Excel, B15). */
  consentPending?: boolean;
}

/** `GET /guardians` query string (B6 `GuardianListQuerySchema`). */
export function guardiansListPath(params: GuardiansListParams): string {
  const query = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize ?? GUARDIANS_PAGE_SIZE),
  });
  const q = params.q.trim().slice(0, 80);
  if (q) query.set('q', q);
  if (params.includeDeleted) query.set('includeDeleted', 'true');
  if (params.consentPending) query.set('consent', 'pending');
  return `/guardians?${query.toString()}`;
}

/** Guardians with a live child in the active site (SITE_ADMIN never sees other families). */
export function useGuardiansList(params: GuardiansListParams) {
  const { siteId } = useActiveSite();
  return useQuery({
    queryKey: queryKeys.guardians.list(siteId, params),
    queryFn: ({ signal }) =>
      apiFetch<Page<GuardianDto>>(guardiansListPath(params), {
        signal,
        siteId: siteId ?? undefined,
      }),
    placeholderData: keepPreviousData,
  });
}

/**
 * F17 · how many guardians of the active site still lack the data consent (dashboard notice).
 * Only for roles that can record it (`enabled`).
 */
export function usePendingConsentCount(enabled: boolean) {
  const { siteId } = useActiveSite();
  return useQuery({
    queryKey: queryKeys.guardians.pendingConsent(siteId),
    queryFn: ({ signal }) =>
      apiFetch<Page<GuardianDto>>(
        guardiansListPath({
          q: '',
          includeDeleted: false,
          page: 1,
          pageSize: 1,
          consentPending: true,
        }),
        { signal, siteId: siteId ?? undefined },
      ),
    select: (data) => data.total,
    enabled,
  });
}

const path = (id: string, suffix = '') => `/guardians/${encodeURIComponent(id)}${suffix}`;

export function useGuardian(id: string | null) {
  return useQuery({
    queryKey: queryKeys.guardians.detail(id ?? ''),
    queryFn: ({ signal }) => apiFetch<GuardianDto>(path(id ?? ''), { signal }),
    enabled: id !== null,
  });
}

/**
 * Exact lookup by document before linking (staff, name only, 60 per 15 min). A mutation, not
 * a query: it runs only when the admin presses "Buscar" and is never cached.
 */
export function useGuardianLookup() {
  return useMutation({
    gcTime: 0,
    mutationFn: (doc: { documentType: DocumentTypeName; documentNumber: string }) =>
      apiFetch<GuardianLookupResponse>(`/guardians/lookup?${new URLSearchParams(doc).toString()}`),
  });
}

function useGuardianMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => refreshPeople(client) });
}

/** Staff edit; `imageConsent: false` also deletes photos left without any consent (B6). */
export function useUpdateGuardian() {
  return useGuardianMutation(({ id, input }: { id: string; input: GuardianUpdateInput }) =>
    apiFetch<GuardianDto>(path(id), { method: 'PATCH', body: input }),
  );
}

export function useDeleteGuardian() {
  return useGuardianMutation((id: string) => apiFetch<void>(path(id), { method: 'DELETE' }));
}

export function useRestoreGuardian() {
  return useGuardianMutation((id: string) =>
    apiFetch<GuardianDto>(path(id, '/restore'), { method: 'POST' }),
  );
}
