'use client';

import type {
  AccountCreatedResponse,
  AccountStatusData,
  PersonAccountDto,
  TemporaryPasswordResponse,
} from '@alq/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { refreshPeople } from './refresh';

/** Portal accounts of families (B6): login = student document / guardian email. */
export type AccountOwner = 'student' | 'guardian';

const path = (owner: AccountOwner, id: string, suffix = '') =>
  `/${owner === 'student' ? 'students' : 'guardians'}/${encodeURIComponent(id)}/account${suffix}`;

/**
 * Answers carrying a temporary password are shown once and must not linger in the mutation
 * cache: `gcTime: 0` drops them as soon as the dialog resets the mutation.
 */
const SECRET_RESULT = { gcTime: 0 } as const;

export function useCreateAccount(owner: AccountOwner) {
  const client = useQueryClient();
  return useMutation({
    ...SECRET_RESULT,
    mutationFn: (id: string) =>
      apiFetch<AccountCreatedResponse>(path(owner, id), { method: 'POST' }),
    onSuccess: () => refreshPeople(client),
  });
}

export function useResetAccountPassword(owner: AccountOwner) {
  const client = useQueryClient();
  return useMutation({
    ...SECRET_RESULT,
    mutationFn: (id: string) =>
      apiFetch<TemporaryPasswordResponse>(path(owner, id, '/reset-password'), {
        method: 'POST',
      }),
    onSuccess: () => refreshPeople(client),
  });
}

/** On or off (INACTIVE closes the sessions). LOCKED comes from failed logins. */
export function useSetAccountStatus(owner: AccountOwner) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: AccountStatusData['status'] }) =>
      apiFetch<PersonAccountDto>(path(owner, id), { method: 'PATCH', body: { status } }),
    onSuccess: () => refreshPeople(client),
  });
}
