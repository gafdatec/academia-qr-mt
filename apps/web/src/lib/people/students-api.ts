'use client';

import type {
  Page,
  PhotoUrlResponse,
  StudentCreateInput,
  StudentDto,
  StudentGuardianInput,
  StudentStatusName,
  StudentSummaryDto,
  StudentUpdateInput,
} from '@alq/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { useActiveSite } from '@/lib/site/site-context';
import type { LinkPatch } from './link-form';
import { refreshPeople } from './refresh';

export const STUDENTS_PAGE_SIZE = 25;

export interface StudentsListParams {
  q: string;
  status: StudentStatusName | 'ALL';
  /** Only honoured by the API for SYSTEM_ADMIN. */
  includeDeleted: boolean;
  /** F15: only students whose uniform is still to be handed over. */
  uniformPending?: boolean;
  page: number;
  /** F18 · rows per page (25 / 50 / 100); default STUDENTS_PAGE_SIZE. */
  pageSize?: number;
}

/** `GET /students` query string (B6 `StudentListQuerySchema`). */
export function studentsListPath(params: StudentsListParams): string {
  const query = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize ?? STUDENTS_PAGE_SIZE),
  });
  const q = params.q.trim().slice(0, 80);
  if (q) query.set('q', q);
  if (params.status !== 'ALL') query.set('status', params.status);
  if (params.includeDeleted) query.set('includeDeleted', 'true');
  if (params.uniformPending) query.set('uniform', 'pending');
  return `/students?${query.toString()}`;
}

/** Students of the active site (`x-site-id`; "all" = every site in scope). */
export function useStudentsList(params: StudentsListParams) {
  const { siteId } = useActiveSite();
  return useQuery({
    queryKey: queryKeys.students.list(siteId, params),
    queryFn: ({ signal }) =>
      apiFetch<Page<StudentSummaryDto>>(studentsListPath(params), {
        signal,
        siteId: siteId ?? undefined,
      }),
    placeholderData: keepPreviousData,
  });
}

const path = (id: string, suffix = '') => `/students/${encodeURIComponent(id)}${suffix}`;

/** One record, without `x-site-id`: the API scopes it by role (out of scope = 404). */
export function useStudent(id: string | null) {
  return useQuery({
    queryKey: queryKeys.students.detail(id ?? ''),
    queryFn: ({ signal }) => apiFetch<StudentDto>(path(id ?? ''), { signal }),
    enabled: id !== null,
  });
}

/**
 * Short-lived signed URL of the private photo (B6, TTL 5 min by default). Refetched before it
 * expires and dropped from the cache soon after the record closes.
 */
export function useStudentPhotoUrl(id: string, hasPhoto: boolean) {
  return useQuery({
    queryKey: queryKeys.students.photo(id),
    queryFn: ({ signal }) => apiFetch<PhotoUrlResponse>(path(id, '/photo-url'), { signal }),
    enabled: hasPhoto,
    staleTime: 60_000,
    refetchInterval: 4 * 60_000,
    gcTime: 60_000,
  });
}

function useStudentMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => refreshPeople(client) });
}

/** The site goes in the body (never in `x-site-id`): the record may be for another site. */
export function useCreateStudent() {
  return useStudentMutation((input: StudentCreateInput) =>
    apiFetch<StudentDto>('/students', { method: 'POST', body: input }),
  );
}

export function useUpdateStudent() {
  return useStudentMutation(({ id, input }: { id: string; input: StudentUpdateInput }) =>
    apiFetch<StudentDto>(path(id), { method: 'PATCH', body: input }),
  );
}

export function useDeleteStudent() {
  return useStudentMutation((id: string) => apiFetch<void>(path(id), { method: 'DELETE' }));
}

export function useRestoreStudent() {
  return useStudentMutation((id: string) =>
    apiFetch<StudentDto>(path(id, '/restore'), { method: 'POST' }),
  );
}

export function useAddGuardianLink() {
  return useStudentMutation(({ id, input }: { id: string; input: StudentGuardianInput }) =>
    apiFetch<StudentDto>(path(id, '/guardians'), { method: 'POST', body: input }),
  );
}

export function useUpdateGuardianLink() {
  return useStudentMutation(
    ({ id, guardianId, input }: { id: string; guardianId: string; input: LinkPatch }) =>
      apiFetch<StudentDto>(path(id, `/guardians/${encodeURIComponent(guardianId)}`), {
        method: 'PATCH',
        body: input,
      }),
  );
}

export function useRemoveGuardianLink() {
  return useStudentMutation(({ id, guardianId }: { id: string; guardianId: string }) =>
    apiFetch<void>(path(id, `/guardians/${encodeURIComponent(guardianId)}`), {
      method: 'DELETE',
    }),
  );
}

/** Raw bytes (already resized and re-encoded in the browser: no EXIF/GPS leaves the phone). */
export function useUploadStudentPhoto() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, photo }: { id: string; photo: Blob }) =>
      apiFetch<void>(path(id, '/photo'), { method: 'PUT', body: photo }),
    onSuccess: (_result, { id }) =>
      Promise.all([
        client.removeQueries({ queryKey: queryKeys.students.photo(id) }),
        refreshPeople(client),
      ]),
  });
}

export function useDeleteStudentPhoto() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch<void>(path(id, '/photo'), { method: 'DELETE' }),
    onSuccess: (_result, id) => {
      client.removeQueries({ queryKey: queryKeys.students.photo(id) });
      return refreshPeople(client);
    },
  });
}
