'use client';

import type {
  LeaveCancelData,
  LeaveCreateInput,
  LeaveDto,
  LeaveEndEarlyData,
  LeaveResultDto,
} from '@alq/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';
import { refreshCatalog } from './refresh';

const enc = encodeURIComponent;

/** F15: leaves (descansos) of one enrollment, newest first (B13 `GET /enrollments/:id/leaves`). */
export function useLeaves(enrollmentId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.enrollments.leaves(enrollmentId),
    queryFn: ({ signal }) =>
      apiFetch<LeaveDto[]>(`/enrollments/${enc(enrollmentId)}/leaves`, { signal }),
    enabled,
  });
}

/**
 * A leave moves the monthly cycle (charges, next period), takes days out of the roll call and
 * shows on the family schedule: enrollments, money, attendance and students are re-read.
 */
function useLeaveMutation<TVars>(fn: (vars: TVars) => Promise<LeaveResultDto>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () =>
      Promise.all([
        refreshCatalog(client),
        client.invalidateQueries({ queryKey: queryKeys.billing.all }),
        client.invalidateQueries({ queryKey: queryKeys.attendance.all }),
        client.invalidateQueries({ queryKey: queryKeys.students.all }),
      ]),
  });
}

export function useCreateLeave() {
  return useLeaveMutation(
    ({ enrollmentId, input }: { enrollmentId: string; input: LeaveCreateInput }) =>
      apiFetch<LeaveResultDto>(`/enrollments/${enc(enrollmentId)}/leaves`, {
        method: 'POST',
        body: input,
      }),
  );
}

/** The student came back sooner: the days not used are given back. */
export function useEndLeaveEarly() {
  return useLeaveMutation(({ leaveId, input }: { leaveId: string; input: LeaveEndEarlyData }) =>
    apiFetch<LeaveResultDto>(`/leaves/${enc(leaveId)}/end-early`, { method: 'POST', body: input }),
  );
}

/** Registered by mistake: every day is given back. */
export function useCancelLeave() {
  return useLeaveMutation(({ leaveId, input }: { leaveId: string; input: LeaveCancelData }) =>
    apiFetch<LeaveResultDto>(`/leaves/${enc(leaveId)}/cancel`, { method: 'POST', body: input }),
  );
}
