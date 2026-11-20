'use client';

import type {
  StudentUniformDto,
  UniformDeliveryCreateInput,
  UniformDeliveryDto,
} from '@alq/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';

const enc = encodeURIComponent;

/**
 * F15 uniform (B13 `GET /students/:id/uniform-deliveries`): pending UNIFORM charges and the
 * deliveries, most recent first. Staff in scope and the student's family (without notes).
 */
export function useStudentUniform(studentId: string | null) {
  return useQuery({
    queryKey: queryKeys.students.uniform(studentId ?? ''),
    queryFn: ({ signal }) =>
      apiFetch<StudentUniformDto>(`/students/${enc(studentId ?? '')}/uniform-deliveries`, {
        signal,
      }),
    enabled: studentId !== null,
  });
}

/**
 * A delivery changes the uniform card, the charge rows ("Entregado el …"), the students list
 * filter "Uniforme pendiente" and the family portal.
 */
function useUniformMutation<TVars>(fn: (vars: TVars) => Promise<UniformDeliveryDto>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.students.all }),
        client.invalidateQueries({ queryKey: queryKeys.billing.all }),
      ]),
  });
}

export function useDeliverUniform() {
  return useUniformMutation(
    ({ studentId, input }: { studentId: string; input: UniformDeliveryCreateInput }) =>
      apiFetch<UniformDeliveryDto>(`/students/${enc(studentId)}/uniform-deliveries`, {
        method: 'POST',
        body: input,
      }),
  );
}

/** A mistake is never deleted: it is revoked with an audited reason. */
export function useRevokeDelivery() {
  return useUniformMutation(({ deliveryId, reason }: { deliveryId: string; reason: string }) =>
    apiFetch<UniformDeliveryDto>(`/uniform-deliveries/${enc(deliveryId)}/revoke`, {
      method: 'POST',
      body: { reason },
    }),
  );
}
