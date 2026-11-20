'use client';

import type { UnreadCountDto } from '@alq/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import { useOnline } from '../offline/online';
import { queryKeys } from '../query-keys';
import type { NotificationFilter, NotificationPage, NotificationScope } from './types';

export const NOTIFICATIONS_PAGE_SIZE = 20;
export const BELL_ITEMS = 5;
/** The badge polls while the tab is visible (TanStack pauses intervals in background tabs). */
export const UNREAD_POLL_MS = 60_000;

/** `x-site-id` only for staff with one site selected; families never send it. */
const siteHeader = (scope: NotificationScope) =>
  scope.area === 'admin' ? (scope.siteId ?? undefined) : undefined;

/** Cache key part: the area plus the site (`all` = every site in scope). */
export const scopeKey = (scope: NotificationScope): string =>
  scope.area === 'admin' ? `admin:${scope.siteId ?? 'all'}` : 'portal';

export function notificationsPath(filter: NotificationFilter, page: number, pageSize: number) {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (filter === 'unread') params.set('unread', 'true');
  return `/notifications?${params}`;
}

/** Unread badge (`GET /notifications/unread-count`): polls every minute while online. */
export function useUnreadCount(scope: NotificationScope) {
  const online = useOnline();
  return useQuery({
    queryKey: queryKeys.notifications.unread(scopeKey(scope)),
    queryFn: ({ signal }) =>
      apiFetch<UnreadCountDto>('/notifications/unread-count', {
        siteId: siteHeader(scope),
        signal,
      }),
    enabled: online,
    refetchInterval: online ? UNREAD_POLL_MS : false,
    refetchOnWindowFocus: true,
  });
}

/** Latest notices for the bell; only fetched while the popover is open. */
export function useLatestNotifications(scope: NotificationScope, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.notifications.list(scopeKey(scope), 'all', 1, BELL_ITEMS),
    queryFn: ({ signal }) =>
      apiFetch<NotificationPage>(notificationsPath('all', 1, BELL_ITEMS), {
        siteId: siteHeader(scope),
        signal,
      }),
    enabled,
    staleTime: 0,
  });
}

export function useNotificationsList(
  scope: NotificationScope,
  filter: NotificationFilter,
  page: number,
) {
  return useQuery({
    queryKey: queryKeys.notifications.list(scopeKey(scope), filter, page, NOTIFICATIONS_PAGE_SIZE),
    queryFn: ({ signal }) =>
      apiFetch<NotificationPage>(notificationsPath(filter, page, NOTIFICATIONS_PAGE_SIZE), {
        siteId: siteHeader(scope),
        signal,
      }),
    placeholderData: (previous) => previous,
  });
}

/** `POST /notifications/:id/read` (idempotent; someone else's id answers 404). */
export function useMarkNotificationRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<void>(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.notifications.all }),
  });
}

/** `POST /notifications/read-all`: own notices of the same scope as the list on screen. */
export function useMarkAllNotificationsRead(scope: NotificationScope) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<void>('/notifications/read-all', { method: 'POST', siteId: siteHeader(scope) }),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.notifications.all }),
  });
}
