'use client';

import type {
  Page,
  TemporaryPasswordResponse,
  UserCreatedResponse,
  UserCreateInput,
  UserDto,
  UserRole,
  UserStatusName,
  UserUpdateInput,
} from '@alq/shared';
import {
  keepPreviousData,
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';

export const USERS_PAGE_SIZE = 25;

export interface UsersListParams {
  q: string;
  role: UserRole | 'ALL';
  status: UserStatusName | 'ALL';
  siteId: string | null;
  includeDeleted: boolean;
  page: number;
  /** F19 · rows per page (25 / 50 / 100, API max 100); default USERS_PAGE_SIZE. */
  pageSize?: number;
}

/** `GET /users` query string (B5 `UserListQuerySchema`). */
export function usersListPath(params: UsersListParams): string {
  const query = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize ?? USERS_PAGE_SIZE),
  });
  const q = params.q.trim().slice(0, 80);
  if (q) query.set('q', q);
  if (params.role !== 'ALL') query.set('role', params.role);
  if (params.status !== 'ALL') query.set('status', params.status);
  if (params.siteId) query.set('siteId', params.siteId);
  if (params.includeDeleted) query.set('includeDeleted', 'true');
  return `/users?${query.toString()}`;
}

export function useUsersList(params: UsersListParams, enabled = true) {
  return useQuery({
    queryKey: queryKeys.users.list(params),
    queryFn: ({ signal }) => apiFetch<Page<UserDto>>(usersListPath(params), { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

const path = (id: string, suffix = '') => `/users/${encodeURIComponent(id)}${suffix}`;

function refreshUsers(client: QueryClient): Promise<unknown> {
  return client.invalidateQueries({ queryKey: queryKeys.users.all });
}

/**
 * Answers carrying a temporary password are shown once and must not linger in the mutation
 * cache: `gcTime: 0` drops them as soon as the dialog resets the mutation.
 */
const SECRET_RESULT = { gcTime: 0 } as const;

export function useCreateUser() {
  const client = useQueryClient();
  return useMutation({
    ...SECRET_RESULT,
    mutationFn: (input: UserCreateInput) =>
      apiFetch<UserCreatedResponse>('/users', { method: 'POST', body: input }),
    onSuccess: () => refreshUsers(client),
  });
}

/** Own-account edits also refresh `/me` (name and email shown in the header). */
export function useUpdateUser() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UserUpdateInput; self?: boolean }) =>
      apiFetch<UserDto>(path(id), { method: 'PATCH', body: input }),
    onSuccess: (_user, { self }) =>
      Promise.all([
        refreshUsers(client),
        self ? client.invalidateQueries({ queryKey: queryKeys.me }) : null,
      ]),
  });
}

export function useDeleteUser() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch<void>(path(id), { method: 'DELETE' }),
    onSuccess: () => refreshUsers(client),
  });
}

export function useRestoreUser() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch<UserDto>(path(id, '/restore'), { method: 'POST' }),
    onSuccess: () => refreshUsers(client),
  });
}

export function useResetUserPassword() {
  const client = useQueryClient();
  return useMutation({
    ...SECRET_RESULT,
    mutationFn: (id: string) =>
      apiFetch<TemporaryPasswordResponse>(path(id, '/reset-password'), { method: 'POST' }),
    onSuccess: () => refreshUsers(client),
  });
}

export function useUnlockUser() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch<void>(path(id, '/unlock'), { method: 'POST' }),
    onSuccess: () => refreshUsers(client),
  });
}
