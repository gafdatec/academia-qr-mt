'use client';

import {
  centsToMoney,
  moneyToCents,
  PAYMENT_METHODS,
  type PaymentDto,
  type PaymentMethodName,
  type PaymentStatusName,
} from '@alq/shared';
import { PaymentRow } from '@/components/billing/billing-rows';
import { FilterChips } from '@/components/filter-chips';
import { Pagination } from '@/components/pagination';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { usePaymentsList } from '@/lib/billing/billing-api';
import { METHOD_LABELS } from '@/lib/billing/labels';
import { formatMoney } from '@/lib/format';
import { dateParam, enumParam, useClampPage, useListParams } from '@/lib/layout/list-params';
import { usePageSize } from '@/lib/layout/page-size';
import { useActiveSite } from '@/lib/site/site-context';

const STATUS_OPTIONS: readonly { value: PaymentStatusName | 'ALL'; label: string }[] = [
  { value: 'VALID', label: 'Válidos' },
  { value: 'VOIDED', label: 'Anulados' },
  { value: 'ALL', label: 'Todos' },
];

/** F19 · filters and page in the URL (names differ from the charges panel). */
const LIST = {
  status: enumParam(
    'pago',
    STATUS_OPTIONS.map((o) => o.value),
    'VALID',
  ),
  method: enumParam<PaymentMethodName | 'ALL'>('metodo', ['ALL', ...PAYMENT_METHODS], 'ALL'),
  from: dateParam('desde'),
  to: dateParam('hasta'),
};

/** Payments of the active site (`GET /payments`), newest first, with their receipts. */
export function PaymentsPanel({ onVoid }: { onVoid?: (payment: PaymentDto) => void }) {
  const { siteId, sites } = useActiveSite();
  const params = useListParams(LIST);
  const { status, method, from, to } = params.values;
  const { page, setPage } = params;
  const [pageSize, setPageSize] = usePageSize();
  // Only real dates reach the URL; a reversed range is ignored until fixed.
  const okFrom = from;
  const okTo = to && (!okFrom || to >= okFrom) ? to : '';
  const list = usePaymentsList({
    status,
    method,
    from: okFrom,
    to: okTo,
    page,
    pageSize,
  });
  const codeOf = (id: string) =>
    siteId === null && sites.length > 1 ? sites.find((s) => s.id === id)?.code : undefined;
  const pageTotal = list.data
    ? centsToMoney(
        list.data.items
          .filter((p) => p.status === 'VALID')
          .reduce((sum, p) => sum + moneyToCents(p.amount), 0),
      )
    : null;
  useClampPage(page, list.data?.total, pageSize, setPage);

  return (
    <section className="space-y-3" aria-label="Pagos recibidos">
      <div className="flex flex-wrap items-end gap-3">
        <FilterChips
          legend="Estado del pago"
          options={STATUS_OPTIONS}
          value={status}
          onChange={(value) => params.set({ status: value })}
        />
        <Select
          aria-label="Método de pago"
          className="w-auto"
          value={method}
          onChange={(e) => params.set({ method: e.target.value as PaymentMethodName | 'ALL' })}
        >
          <option value="ALL">Todos los métodos</option>
          {PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {METHOD_LABELS[m]}
            </option>
          ))}
        </Select>
        <div className="space-y-1">
          <Label htmlFor="payments-from">Desde</Label>
          <Input
            id="payments-from"
            type="date"
            value={from}
            onChange={(e) => params.set({ from: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="payments-to">Hasta</Label>
          <Input
            id="payments-to"
            type="date"
            value={to}
            min={okFrom || undefined}
            onChange={(e) => params.set({ to: e.target.value })}
          />
        </div>
      </div>
      {list.isPending ? (
        <div className="flex justify-center py-10 text-heading">
          <Spinner className="size-8" label="Cargando pagos" />
        </div>
      ) : list.isError ? (
        <Alert tone="error">
          <p>{errorMessage(list.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => list.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : list.data.items.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-8 text-center text-muted">
          No hay pagos con esos filtros.
        </p>
      ) : (
        <div className="space-y-4">
          {pageTotal && status !== 'VOIDED' ? (
            <p className="text-sm text-muted">
              {list.data.total} {list.data.total === 1 ? 'pago' : 'pagos'} · válidos en esta página:{' '}
              <strong className="text-ink">{formatMoney(pageTotal)}</strong>
            </p>
          ) : null}
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {list.data.items.map((payment) => (
              <PaymentRow
                key={payment.id}
                payment={payment}
                showStudent
                siteCode={codeOf(payment.siteId)}
                onVoid={onVoid ? () => onVoid(payment) : undefined}
              />
            ))}
          </ul>
          <Pagination
            page={page}
            pageSize={pageSize}
            total={list.data.total}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              params.resetPage();
            }}
          />
        </div>
      )}
    </section>
  );
}
