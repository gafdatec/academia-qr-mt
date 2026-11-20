'use client';

import type {
  ChargeConceptName,
  ChargeDto,
  ChargeStatusName,
  InstallmentPlanInput,
  ManualChargeCreateData,
  Page,
  PaymentCreateInput,
  PaymentDto,
  PaymentMethodName,
  PaymentResultDto,
  PaymentStatusName,
  StudentAccountDto,
} from '@alq/shared';
import {
  keepPreviousData,
  type QueryClient,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { refreshAttendance } from '@/lib/attendance/attendance-api';
import { queryKeys } from '@/lib/query-keys';
import { useActiveSite } from '@/lib/site/site-context';

export const BILLING_PAGE_SIZE = 25;

export type ChargeStatusFilter = ChargeStatusName | 'OPEN' | 'OVERDUE' | 'ALL';

export interface ChargesListParams {
  status: ChargeStatusFilter;
  concept: ChargeConceptName | 'ALL';
  page: number;
  /** F18 · rows per page (25 / 50 / 100); default BILLING_PAGE_SIZE. */
  pageSize?: number;
}

/** `GET /charges` query string (B10 `ChargeListQuerySchema`). */
export function chargesListPath(params: ChargesListParams): string {
  const query = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize ?? BILLING_PAGE_SIZE),
    status: params.status,
  });
  if (params.concept !== 'ALL') query.set('concept', params.concept);
  return `/charges?${query.toString()}`;
}

export interface PaymentsListParams {
  status: PaymentStatusName | 'ALL';
  method: PaymentMethodName | 'ALL';
  /** Lima dates (YYYY-MM-DD) or '' for no bound. */
  from: string;
  to: string;
  page: number;
  /** F18 · rows per page (25 / 50 / 100); default BILLING_PAGE_SIZE. */
  pageSize?: number;
}

/** `GET /payments` query string (B10 `PaymentListQuerySchema`). */
export function paymentsListPath(params: PaymentsListParams): string {
  const query = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize ?? BILLING_PAGE_SIZE),
  });
  if (params.status !== 'ALL') query.set('status', params.status);
  if (params.method !== 'ALL') query.set('method', params.method);
  if (params.from) query.set('from', params.from);
  if (params.to) query.set('to', params.to);
  return `/payments?${query.toString()}`;
}

const id = (value: string) => encodeURIComponent(value);

/** Charges of the active site (`x-site-id`; "all" = every site in scope). */
export function useChargesList(params: ChargesListParams) {
  const { siteId } = useActiveSite();
  return useQuery({
    queryKey: queryKeys.billing.charges(siteId, params),
    queryFn: ({ signal }) =>
      apiFetch<Page<ChargeDto>>(chargesListPath(params), {
        signal,
        siteId: siteId ?? undefined,
      }),
    placeholderData: keepPreviousData,
  });
}

/** Payments of the active site. */
export function usePaymentsList(params: PaymentsListParams) {
  const { siteId } = useActiveSite();
  return useQuery({
    queryKey: queryKeys.billing.payments(siteId, params),
    queryFn: ({ signal }) =>
      apiFetch<Page<PaymentDto>>(paymentsListPath(params), {
        signal,
        siteId: siteId ?? undefined,
      }),
    placeholderData: keepPreviousData,
  });
}

/** One payment (receipt). No header: the API scopes it by role (out of scope = 404). */
export function usePayment(paymentId: string | null) {
  return useQuery({
    queryKey: queryKeys.billing.payment(paymentId ?? ''),
    queryFn: ({ signal }) => apiFetch<PaymentDto>(`/payments/${id(paymentId ?? '')}`, { signal }),
    enabled: paymentId !== null,
  });
}

/**
 * F15: charges by id (`GET /charges/:id`, scoped by role), e.g. the charges a receipt paid, to
 * print what is still owed and the next date of a payment plan.
 */
export function useCharges(chargeIds: readonly string[]) {
  return useQueries({
    queries: chargeIds.map((chargeId) => ({
      queryKey: queryKeys.billing.charge(chargeId),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        apiFetch<ChargeDto>(`/charges/${id(chargeId)}`, { signal }),
    })),
  });
}

/** `GET /charges/:id` once, outside React Query's cache (the charge just changed). */
export function fetchCharge(chargeId: string): Promise<ChargeDto> {
  return apiFetch<ChargeDto>(`/charges/${id(chargeId)}`);
}

/** `GET /students/:id/billing`: status, open charges, credit, latest payments. */
export function useStudentAccount(studentId: string | null) {
  return useQuery({
    queryKey: queryKeys.billing.account(studentId ?? ''),
    queryFn: ({ signal }) =>
      apiFetch<StudentAccountDto>(`/students/${id(studentId ?? '')}/billing`, { signal }),
    enabled: studentId !== null,
  });
}

/**
 * Every money write changes lists, the student account and the debt alert of the scanner and
 * the attendance screens.
 */
export function refreshBilling(client: QueryClient): Promise<unknown> {
  return Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.billing.all }),
    // F15: a new, waived or voided uniform charge changes the uniform card of the record.
    client.invalidateQueries({ queryKey: queryKeys.students.uniforms }),
    refreshAttendance(client),
  ]);
}

function useBillingMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => refreshBilling(client) });
}

/**
 * `POST /payments` (201 new, 200 replay of the same `clientRef`). No `x-site-id`: the
 * student's site applies. The caller keeps the clientRef while the dialog is open, so a retry
 * after a network error never charges twice.
 */
export function useCreatePayment() {
  return useBillingMutation((input: PaymentCreateInput) =>
    apiFetch<PaymentResultDto>('/payments', { method: 'POST', body: input }),
  );
}

export function useVoidPayment() {
  return useBillingMutation(({ paymentId, reason }: { paymentId: string; reason: string }) =>
    apiFetch<PaymentResultDto>(`/payments/${id(paymentId)}/void`, {
      method: 'POST',
      body: { reason },
    }),
  );
}

/** Manual charge (matrícula, uniforme, torneo, otro). */
export function useCreateCharge() {
  return useBillingMutation((input: ManualChargeCreateData) =>
    apiFetch<ChargeDto>('/charges', { method: 'POST', body: input }),
  );
}

/** Exonerar lo que falta pagar de una cuota (motivo auditado). */
export function useWaiveCharge() {
  return useBillingMutation(({ chargeId, reason }: { chargeId: string; reason: string }) =>
    apiFetch<ChargeDto>(`/charges/${id(chargeId)}/waive`, { method: 'POST', body: { reason } }),
  );
}

/** F15 pago a cuenta: sets or replaces the parts of an open charge (B13). */
export function useSetInstallments() {
  return useBillingMutation(
    ({ chargeId, plan }: { chargeId: string; plan: InstallmentPlanInput }) =>
      apiFetch<ChargeDto>(`/charges/${id(chargeId)}/installments`, { method: 'PUT', body: plan }),
  );
}

/** Removes the plan: the charge is due on its own date again. */
export function useClearInstallments() {
  return useBillingMutation((chargeId: string) =>
    apiFetch<ChargeDto>(`/charges/${id(chargeId)}/installments`, { method: 'DELETE' }),
  );
}
