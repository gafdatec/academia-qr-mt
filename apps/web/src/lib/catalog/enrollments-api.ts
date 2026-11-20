'use client';

import type {
  EnrollmentCreateInput,
  EnrollmentDto,
  EnrollmentEndInput,
  EnrollmentUpdateInput,
  Page,
  StudentScheduleDto,
} from '@alq/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { OPTIONS_PAGE_SIZE } from './groups-api';
import { refreshCatalog } from './refresh';

export interface EnrollmentsListParams {
  studentId?: string;
  groupId?: string;
  /** `OPEN` = ACTIVE + PAUSED (default of the API); `ALL` adds the ended ones. */
  status: 'OPEN' | 'ALL';
}

/** `GET /enrollments` query string (B7 `EnrollmentListQuerySchema`), newest first. */
export function enrollmentsListPath(params: EnrollmentsListParams): string {
  const query = new URLSearchParams({
    page: '1',
    pageSize: String(OPTIONS_PAGE_SIZE),
    status: params.status,
  });
  if (params.studentId) query.set('studentId', params.studentId);
  if (params.groupId) query.set('groupId', params.groupId);
  return `/enrollments?${query.toString()}`;
}

/**
 * Enrollments of a student or a group. Never with `x-site-id`: the API scopes them by role
 * (a record may belong to a site other than the selected one).
 */
export function useEnrollments(params: EnrollmentsListParams, enabled = true) {
  return useQuery({
    queryKey: queryKeys.enrollments.list(params),
    queryFn: ({ signal }) => apiFetch<Page<EnrollmentDto>>(enrollmentsListPath(params), { signal }),
    enabled,
  });
}

/** Weekly schedule of a student (open enrollments with their slots). */
export function useStudentSchedule(studentId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.enrollments.schedule(studentId),
    queryFn: ({ signal }) =>
      apiFetch<StudentScheduleDto>(`/students/${encodeURIComponent(studentId)}/schedule`, {
        signal,
      }),
    enabled,
  });
}

function useEnrollmentMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // Open enrollments block moving/withdrawing a student: the record re-reads it too.
    onSuccess: () =>
      Promise.all([
        refreshCatalog(client),
        client.invalidateQueries({ queryKey: queryKeys.students.all }),
      ]),
  });
}

export function useCreateEnrollment() {
  return useEnrollmentMutation((input: EnrollmentCreateInput) =>
    apiFetch<EnrollmentDto>('/enrollments', { method: 'POST', body: input }),
  );
}

/** Plan / discount change and pause ↔ resume. */
export function useUpdateEnrollment() {
  return useEnrollmentMutation(({ id, input }: { id: string; input: EnrollmentUpdateInput }) =>
    apiFetch<EnrollmentDto>(`/enrollments/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: input,
    }),
  );
}

export function useEndEnrollment() {
  return useEnrollmentMutation(({ id, input }: { id: string; input: EnrollmentEndInput }) =>
    apiFetch<EnrollmentDto>(`/enrollments/${encodeURIComponent(id)}/end`, {
      method: 'POST',
      body: input,
    }),
  );
}
