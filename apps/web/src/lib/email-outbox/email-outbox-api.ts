'use client';

import type {
  EmailOutboxItemDto,
  EmailStatsDto,
  EmailStatusName,
  EmailTemplateName,
  Page,
} from '@alq/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';

export const EMAIL_OUTBOX_PAGE_SIZE = 25;

export interface EmailOutboxListParams {
  status: EmailStatusName | 'ALL';
  template: EmailTemplateName | 'ALL';
  /** Filter by the email's site (null = every site). */
  siteId: string | null;
  /** Lima dates `YYYY-MM-DD` (empty = no bound). */
  from: string;
  to: string;
  page: number;
  /** F19 · rows per page (25 / 50 / 100, API max 100); default EMAIL_OUTBOX_PAGE_SIZE. */
  pageSize?: number;
}

/** `GET /email-outbox` (B11 `EmailOutboxListQuerySchema`). Admin data: never `x-site-id`. */
export function emailOutboxPath(params: EmailOutboxListParams): string {
  const query = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize ?? EMAIL_OUTBOX_PAGE_SIZE),
  });
  if (params.status !== 'ALL') query.set('status', params.status);
  if (params.template !== 'ALL') query.set('template', params.template);
  if (params.siteId) query.set('siteId', params.siteId);
  if (params.from) query.set('from', params.from);
  if (params.to) query.set('to', params.to);
  return `/email-outbox?${query.toString()}`;
}

export function useEmailOutboxList(params: EmailOutboxListParams, enabled = true) {
  return useQuery({
    queryKey: queryKeys.emailOutbox.list(params),
    queryFn: ({ signal }) =>
      apiFetch<Page<EmailOutboxItemDto>>(emailOutboxPath(params), { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Sends of today and this month (Lima), pending, failed, provider and enabled templates. */
export function useEmailStats(enabled = true) {
  return useQuery({
    queryKey: queryKeys.emailOutbox.stats,
    queryFn: ({ signal }) => apiFetch<EmailStatsDto>('/email-outbox/stats', { signal }),
    enabled,
  });
}

/**
 * Only a FAILED email of an enabled template, never a password reset (the API answers 409
 * `EMAIL_NOT_RETRYABLE` otherwise); audited by the API.
 */
export function canRetryEmail(
  item: Pick<EmailOutboxItemDto, 'status' | 'template'>,
  enabledTemplates: readonly EmailTemplateName[] | undefined,
): boolean {
  return (
    item.status === 'FAILED' &&
    item.template !== 'PASSWORD_RESET' &&
    (enabledTemplates?.includes(item.template) ?? false)
  );
}

export function useRetryEmail() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<EmailOutboxItemDto>(`/email-outbox/${encodeURIComponent(id)}/retry`, {
        method: 'POST',
      }),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.emailOutbox.all }),
  });
}
