'use client';

import {
  type ImportBatchDto,
  type ImportBatchSummaryDto,
  type ImportPreviewDto,
  type ImportSummary,
  type Page,
  XLSX_CONTENT_TYPE,
} from '@alq/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { importFileName } from './import-file';

/**
 * F17 · bulk load of the client's Excel (B15 `/imports`, SYSTEM_ADMIN only). The workbook travels
 * as the raw request body with the Excel content type (browsers give `.xlsx` files an empty or
 * different type on some systems, so it is always set here). Administration data: never sent
 * with `x-site-id` (the load names its sites in the file).
 */
function asXlsx(file: File): Blob {
  return new Blob([file], { type: XLSX_CONTENT_TYPE });
}

export function importPreviewPath(file: File): string {
  return `/imports/preview?${new URLSearchParams({ fileName: importFileName(file) }).toString()}`;
}

export function importLoadPath(file: File, sha256: string): string {
  return `/imports?${new URLSearchParams({ fileName: importFileName(file), sha256 }).toString()}`;
}

/** What the file would load (writes nothing). A mutation: it runs only when asked. */
export function useImportPreview() {
  return useMutation({
    gcTime: 0,
    mutationFn: (file: File) =>
      apiFetch<ImportPreviewDto>(importPreviewPath(file), { method: 'POST', body: asXlsx(file) }),
  });
}

/**
 * Loads the valid rows of the SAME file as the preview. Afterwards every list may have changed
 * (students, guardians, groups, plans, charges, the dashboard): all cached data is refreshed,
 * except the session.
 */
export function useImportLoad() {
  const client = useQueryClient();
  return useMutation({
    gcTime: 0,
    mutationFn: ({ file, sha256 }: { file: File; sha256: string }) =>
      apiFetch<ImportBatchDto>(importLoadPath(file, sha256), {
        method: 'POST',
        body: asXlsx(file),
      }),
    onSuccess: () => client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'me' }),
  });
}

export function importsListPath(page: number, pageSize: number): string {
  return `/imports?${new URLSearchParams({ page: String(page), pageSize: String(pageSize) }).toString()}`;
}

/** "Cargas anteriores": newest first (B15 `GET /imports`). */
export function useImportsList(page: number, pageSize: number) {
  return useQuery({
    queryKey: queryKeys.imports.list(page, pageSize),
    queryFn: ({ signal }) =>
      apiFetch<Page<ImportBatchSummaryDto>>(importsListPath(page, pageSize), { signal }),
    placeholderData: keepPreviousData,
  });
}

/** One load with its skipped rows (row numbers and reasons only, never personal data). */
export function useImportBatch(id: string | null) {
  return useQuery({
    queryKey: queryKeys.imports.detail(id ?? ''),
    queryFn: ({ signal }) =>
      apiFetch<ImportBatchDto>(`/imports/${encodeURIComponent(id ?? '')}`, { signal }),
    enabled: id !== null,
  });
}

/** Something would be written: a new student, group or fee plan (same rule as the API). */
export function hasWork(summary: ImportSummary): boolean {
  return summary.students.created + summary.groups.created + summary.feePlans.created > 0;
}
