'use client';

import type {
  DebtorPageDto,
  WhatsappReminderPreviewDto,
  WhatsappReminderResultDto,
  WhatsappSettingsDto,
  WhatsappSettingsInput,
} from '@alq/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { useActiveSite } from '@/lib/site/site-context';

/**
 * F39 · debt reminders by WhatsApp (B37). The message comes written by the API; the web only
 * opens the `wa.me` link and records it (counter per charge, audited).
 */

/** `GET /students/:id/whatsapp-reminder` (no site header: the student's own site applies). */
export function useWhatsappPreview(studentId: string, guardianId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.billing.whatsapp(studentId, guardianId),
    queryFn: ({ signal }) => {
      const query = guardianId ? `?guardianId=${encodeURIComponent(guardianId)}` : '';
      return apiFetch<WhatsappReminderPreviewDto>(
        `/students/${encodeURIComponent(studentId)}/whatsapp-reminder${query}`,
        { signal },
      );
    },
    enabled,
    // Amounts and counters change with every payment and reminder.
    gcTime: 0,
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
}

export interface RecordWhatsappInput {
  studentId: string;
  guardianId: string;
  clientRef: string;
}

/** `POST /students/:id/whatsapp-reminder`: counters live in billing (charges, debtors). */
export function useRecordWhatsapp() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ studentId, guardianId, clientRef }: RecordWhatsappInput) =>
      apiFetch<WhatsappReminderResultDto>(
        `/students/${encodeURIComponent(studentId)}/whatsapp-reminder`,
        { method: 'POST', body: { guardianId, clientRef } },
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.billing.all }),
  });
}

/** `GET /debtors` of the active site (or every site in scope), largest debt first. */
export function useDebtors(page: number, pageSize: number) {
  const { siteId } = useActiveSite();
  return useQuery({
    queryKey: queryKeys.billing.debtors(siteId, page, pageSize),
    queryFn: ({ signal }) =>
      apiFetch<DebtorPageDto>(`/debtors?page=${page}&pageSize=${pageSize}`, {
        signal,
        siteId: siteId ?? undefined,
      }),
    placeholderData: keepPreviousData,
  });
}

export function useWhatsappSettings(enabled = true) {
  return useQuery({
    queryKey: queryKeys.whatsappSettings,
    queryFn: ({ signal }) =>
      apiFetch<WhatsappSettingsDto>('/whatsapp-reminders/settings', { signal }),
    enabled,
  });
}

/** `PUT /whatsapp-reminders/settings` (SYSTEM_ADMIN). */
export function useSaveWhatsappSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: WhatsappSettingsInput) =>
      apiFetch<WhatsappSettingsDto>('/whatsapp-reminders/settings', {
        method: 'PUT',
        body: input,
      }),
    onSuccess: (saved) => {
      client.setQueryData(queryKeys.whatsappSettings, saved);
      // Open previews were written with the old template.
      return client.invalidateQueries({ queryKey: ['billing', 'whatsapp'] });
    },
  });
}
