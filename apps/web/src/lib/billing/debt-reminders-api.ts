'use client';

import type {
  DebtReminderBulkResultDto,
  DebtReminderPreviewDto,
  DebtReminderResultDto,
} from '@alq/shared';
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';

/** A reminder adds an email to the outbox and an in-app notice for the family. */
function refreshAfterReminder(client: QueryClient): Promise<unknown> {
  return Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.emailOutbox.all }),
    client.invalidateQueries({ queryKey: queryKeys.notifications.all }),
    client.invalidateQueries({ queryKey: queryKeys.debtReminders.all }),
  ]);
}

/** `POST /students/:id/debt-reminder` (no site header: the student's own site applies). */
export function useSendDebtReminder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (studentId: string) =>
      apiFetch<DebtReminderResultDto>(`/students/${encodeURIComponent(studentId)}/debt-reminder`, {
        method: 'POST',
      }),
    onSuccess: () => refreshAfterReminder(client),
  });
}

/**
 * `GET /debt-reminders/preview` of ONE site (the API requires the active site). Never kept:
 * the numbers change with every payment and every reminder.
 */
export function useDebtReminderPreview(siteId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.debtReminders.preview(siteId ?? ''),
    queryFn: ({ signal }) =>
      apiFetch<DebtReminderPreviewDto>('/debt-reminders/preview', {
        signal,
        siteId: siteId ?? undefined,
      }),
    enabled: enabled && siteId !== null,
    gcTime: 0,
    staleTime: 0,
  });
}

/** `POST /debt-reminders`: every student of the site with overdue money (≤ 500). */
export function useSendDebtReminders() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (siteId: string) =>
      apiFetch<DebtReminderBulkResultDto>('/debt-reminders', { method: 'POST', siteId }),
    onSuccess: () => refreshAfterReminder(client),
  });
}
