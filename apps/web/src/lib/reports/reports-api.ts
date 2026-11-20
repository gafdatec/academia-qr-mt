'use client';

import type { GroupDto, Page, PaymentMethodName, ReportFormat, ReportName } from '@alq/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { apiDownload, apiFetch } from '@/lib/api/client';
import { saveBlob } from '@/lib/browser';
import { queryKeys } from '@/lib/query-keys';
import { useActiveSite } from '@/lib/site/site-context';

/** Groups offered in the report filters (one site has a handful; "all" lists every site's). */
export const REPORT_GROUPS_PAGE_SIZE = 100;

/** Filters of each report (B12 `*ReportQuerySchema`); `null` / `'ALL'` = no filter. */
export type ReportRequest =
  | { report: 'students'; status: 'active' | 'all'; groupId: string | null }
  | {
      report: 'attendance';
      from: string;
      to: string;
      view: 'detail' | 'summary';
      groupId: string | null;
    }
  | {
      report: 'payments';
      from: string;
      to: string;
      method: PaymentMethodName | 'ALL';
      includeVoided: boolean;
    }
  | { report: 'overdue' };

/** `GET /reports/<name>?format=…` query string; only known filters, never free text. */
export function reportPath(request: ReportRequest, format: ReportFormat): string {
  const query = new URLSearchParams({ format });
  switch (request.report) {
    case 'students':
      if (request.status !== 'active') query.set('status', request.status);
      if (request.groupId) query.set('groupId', request.groupId);
      break;
    case 'attendance':
      query.set('from', request.from);
      query.set('to', request.to);
      query.set('view', request.view);
      if (request.groupId) query.set('groupId', request.groupId);
      break;
    case 'payments':
      query.set('from', request.from);
      query.set('to', request.to);
      if (request.method !== 'ALL') query.set('method', request.method);
      if (request.includeVoided) query.set('includeVoided', 'true');
      break;
    case 'overdue':
      break;
  }
  return `/reports/${request.report}?${query.toString()}`;
}

const FALLBACK_NAMES: Record<ReportName, string> = {
  students: 'padron-alumnos',
  attendance: 'asistencia',
  payments: 'pagos',
  overdue: 'morosidad',
};

/** Used only when the API sends no usable `Content-Disposition` (it always does). */
export function reportFallbackName(report: ReportName, format: ReportFormat, today: string) {
  return `${FALLBACK_NAMES[report]}-${today}.${format}`;
}

/**
 * Downloads a report of the active site scope (`x-site-id` only with one site selected) and
 * hands it to the browser. Never cached: each click is a new, audited export (`EXPORT`).
 */
export function useDownloadReport() {
  const { siteId } = useActiveSite();
  return useMutation({
    mutationFn: async ({
      request,
      format,
      today,
    }: {
      request: ReportRequest;
      format: ReportFormat;
      today: string;
    }) => {
      const file = await apiDownload(
        reportPath(request, format),
        reportFallbackName(request.report, format, today),
        { siteId: siteId ?? undefined },
      );
      saveBlob(file.blob, file.filename);
      return file.filename;
    },
  });
}

/** Groups (any status, not deleted) of the active site scope, for the "Grupo" filter. */
export function useReportGroups() {
  const { siteId } = useActiveSite();
  return useQuery({
    queryKey: queryKeys.reports.groups(siteId),
    queryFn: ({ signal }) =>
      apiFetch<Page<GroupDto>>(`/groups?page=1&pageSize=${REPORT_GROUPS_PAGE_SIZE}`, {
        signal,
        siteId: siteId ?? undefined,
      }),
    staleTime: 5 * 60_000,
  });
}
