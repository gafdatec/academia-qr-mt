'use client';

import type {
  GroupCreateInput,
  GroupDto,
  GroupScheduleCreateInput,
  GroupStatusName,
  GroupUpdateInput,
  Page,
  WeekdayName,
} from '@alq/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { useActiveSite } from '@/lib/site/site-context';
import { refreshCatalog } from './refresh';

export const GROUPS_PAGE_SIZE = 25;
/** Enough for one site's catalogue (the academy has a handful of groups per site). */
export const OPTIONS_PAGE_SIZE = 100;

export interface GroupsListParams {
  q: string;
  status: GroupStatusName | 'ALL';
  weekday: WeekdayName | 'ALL';
  /** Only honoured by the API for SYSTEM_ADMIN. */
  includeDeleted: boolean;
  /** F16: only groups without a coach (B13 `coach=missing`). */
  withoutCoach: boolean;
  page: number;
  /** F19 · rows per page (25 / 50 / 100, API max 100); default GROUPS_PAGE_SIZE. */
  pageSize?: number;
}

/** `GET /groups` query string (B7 `GroupListQuerySchema`). */
export function groupsListPath(params: GroupsListParams): string {
  const query = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize ?? GROUPS_PAGE_SIZE),
  });
  const q = params.q.trim().slice(0, 80);
  if (q) query.set('q', q);
  if (params.status !== 'ALL') query.set('status', params.status);
  if (params.weekday !== 'ALL') query.set('weekday', params.weekday);
  if (params.withoutCoach) query.set('coach', 'missing');
  if (params.includeDeleted) query.set('includeDeleted', 'true');
  return `/groups?${query.toString()}`;
}

/** Groups of the active site (`x-site-id`; "all" = every site in scope). */
export function useGroupsList(params: GroupsListParams) {
  const { siteId } = useActiveSite();
  return useQuery({
    queryKey: queryKeys.groups.list(siteId, params),
    queryFn: ({ signal }) =>
      apiFetch<Page<GroupDto>>(groupsListPath(params), { signal, siteId: siteId ?? undefined }),
    placeholderData: keepPreviousData,
  });
}

/**
 * F16: how many ACTIVE groups of the active site have no coach (families see the coach in their
 * schedule). Only the total is read (`pageSize=1`).
 */
export function useGroupsWithoutCoach(enabled: boolean) {
  const { siteId } = useActiveSite();
  return useQuery({
    queryKey: queryKeys.groups.withoutCoach(siteId),
    queryFn: ({ signal }) =>
      apiFetch<Page<GroupDto>>('/groups?page=1&pageSize=1&status=ACTIVE&coach=missing', {
        signal,
        siteId: siteId ?? undefined,
      }),
    select: (data) => data.total,
    enabled,
  });
}

/** Active groups of ONE site (the student's), for the enroll dialog. */
export function useGroupOptions(siteId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.groups.options(siteId),
    queryFn: ({ signal }) =>
      apiFetch<Page<GroupDto>>(`/groups?page=1&pageSize=${OPTIONS_PAGE_SIZE}&status=ACTIVE`, {
        signal,
        siteId,
      }),
    enabled,
  });
}

const path = (id: string, suffix = '') => `/groups/${encodeURIComponent(id)}${suffix}`;

/** One group, without `x-site-id`: the API scopes it by role (out of scope = 404). */
export function useGroup(id: string | null) {
  return useQuery({
    queryKey: queryKeys.groups.detail(id ?? ''),
    queryFn: ({ signal }) => apiFetch<GroupDto>(path(id ?? ''), { signal }),
    enabled: id !== null,
  });
}

function useGroupMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => refreshCatalog(client) });
}

/** The site goes in the body (never in `x-site-id`), like students. */
export function useCreateGroup() {
  return useGroupMutation((input: GroupCreateInput) =>
    apiFetch<GroupDto>('/groups', { method: 'POST', body: input }),
  );
}

export function useUpdateGroup() {
  return useGroupMutation(({ id, input }: { id: string; input: GroupUpdateInput }) =>
    apiFetch<GroupDto>(path(id), { method: 'PATCH', body: input }),
  );
}

export function useDeleteGroup() {
  return useGroupMutation((id: string) => apiFetch<void>(path(id), { method: 'DELETE' }));
}

export function useRestoreGroup() {
  return useGroupMutation((id: string) =>
    apiFetch<GroupDto>(path(id, '/restore'), { method: 'POST' }),
  );
}

export function useAddSchedule() {
  return useGroupMutation(({ id, input }: { id: string; input: GroupScheduleCreateInput }) =>
    apiFetch<GroupDto>(path(id, '/schedules'), { method: 'POST', body: input }),
  );
}

export function useUpdateSchedule() {
  return useGroupMutation(
    ({
      id,
      scheduleId,
      input,
    }: {
      id: string;
      scheduleId: string;
      input: Partial<GroupScheduleCreateInput>;
    }) =>
      apiFetch<GroupDto>(path(id, `/schedules/${encodeURIComponent(scheduleId)}`), {
        method: 'PATCH',
        body: input,
      }),
  );
}

export function useDeleteSchedule() {
  return useGroupMutation(({ id, scheduleId }: { id: string; scheduleId: string }) =>
    apiFetch<void>(path(id, `/schedules/${encodeURIComponent(scheduleId)}`), {
      method: 'DELETE',
    }),
  );
}
