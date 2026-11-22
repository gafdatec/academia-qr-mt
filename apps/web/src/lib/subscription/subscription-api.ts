'use client';

import {
  type AcademyProfileDto,
  type AcademyProfileInput,
  API_PREFIX,
  can,
  type LegalAcceptanceDto,
  type LegalAcceptanceInput,
  type LegalDocumentDto,
  type LicenseActivationResultDto,
  type SubscriptionDetailDto,
  type SubscriptionStatusDto,
} from '@alq/shared';
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session-context';
import { queryKeys } from '@/lib/query-keys';

/**
 * F22 · "Mi plan" (B17). Administration data: never sent with `x-site-id`. Every write
 * invalidates the whole `subscription` family (status, detail, profile, documents).
 */
export function refreshSubscription(client: QueryClient): Promise<void> {
  return client.invalidateQueries({ queryKey: queryKeys.subscription.all });
}

/** Plan state for every staff role (shell banner, suspended screen, "Mi plan"). */
export function useSubscriptionStatus(enabled = true) {
  return useQuery({
    queryKey: queryKeys.subscription.status,
    queryFn: ({ signal }) => apiFetch<SubscriptionStatusDto>('/subscription/status', { signal }),
    staleTime: 60_000,
    enabled,
  });
}

/** Status + license history, catalog and sales contact (SYSTEM_ADMIN; GENERAL_ADMIN reads). */
export function useSubscriptionDetail() {
  const me = useSession();
  return useQuery({
    queryKey: queryKeys.subscription.detail,
    queryFn: ({ signal }) => apiFetch<SubscriptionDetailDto>('/subscription', { signal }),
    enabled: can(me.role, 'academy', 'read'),
  });
}

export function useAcademyProfile() {
  const me = useSession();
  return useQuery({
    queryKey: queryKeys.subscription.profile,
    queryFn: ({ signal }) =>
      apiFetch<{ profile: AcademyProfileDto | null }>('/academy-profile', { signal }),
    enabled: can(me.role, 'academy', 'read'),
  });
}

/** The three documents filled with the academy data (only once the profile exists). */
export function useLegalPreview(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.subscription.preview,
    queryFn: ({ signal }) => apiFetch<LegalDocumentDto[]>('/legal/preview', { signal }),
    enabled,
    staleTime: 0,
  });
}

/** Accepted copies (SYSTEM_ADMIN only: they carry the owner's document). */
export function useLegalAcceptances() {
  const me = useSession();
  return useQuery({
    queryKey: queryKeys.subscription.acceptances,
    queryFn: ({ signal }) => apiFetch<LegalAcceptanceDto[]>('/legal/acceptances', { signal }),
    enabled: can(me.role, 'legal', 'read'),
  });
}

/** Printable copy of an accepted document (HTML, opened in a new tab; same-origin cookies). */
export function acceptedDocumentUrl(id: string): string {
  return `${API_PREFIX}/legal/acceptances/${encodeURIComponent(id)}/document`;
}

function useSubscriptionMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => refreshSubscription(client) });
}

export function useSaveAcademyProfile() {
  return useSubscriptionMutation((input: AcademyProfileInput) =>
    apiFetch<{ profile: AcademyProfileDto }>('/academy-profile', { method: 'PUT', body: input }),
  );
}

export function useActivateLicense() {
  return useSubscriptionMutation((input: { token: string; acceptances: LegalAcceptanceInput[] }) =>
    apiFetch<LicenseActivationResultDto>('/subscription/license', {
      method: 'POST',
      body: input,
    }),
  );
}

export function useAcceptLegal() {
  return useSubscriptionMutation((acceptances: LegalAcceptanceInput[]) =>
    apiFetch<{ acceptanceIds: string[]; status: SubscriptionStatusDto }>('/legal/acceptances', {
      method: 'POST',
      body: { acceptances },
    }),
  );
}
