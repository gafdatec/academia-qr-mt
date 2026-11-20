'use client';

import { CHARGE_CONCEPTS, type ChargeConceptName, type ChargeDto } from '@alq/shared';
import { ChargeRow } from '@/components/billing/billing-rows';
import { FilterChips } from '@/components/filter-chips';
import { Pagination } from '@/components/pagination';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { type ChargeStatusFilter, useChargesList } from '@/lib/billing/billing-api';
import { CONCEPT_LABELS } from '@/lib/billing/labels';
import { enumParam, useClampPage, useListParams } from '@/lib/layout/list-params';
import { usePageSize } from '@/lib/layout/page-size';
import { useActiveSite } from '@/lib/site/site-context';
import { DebtRemindersAction } from './debt-reminders-dialog';

const STATUS_OPTIONS: readonly { value: ChargeStatusFilter; label: string }[] = [
  { value: 'OVERDUE', label: 'Vencidas' },
  { value: 'OPEN', label: 'Por cobrar' },
  { value: 'PAID', label: 'Pagadas' },
  { value: 'WAIVED', label: 'Exoneradas' },
  { value: 'ALL', label: 'Todas' },
];

/** F19 · filters and page in the URL (names differ from the payments panel: one view at a time). */
const LIST = {
  status: enumParam(
    'cuota',
    STATUS_OPTIONS.map((o) => o.value),
    'OVERDUE',
  ),
  concept: enumParam<ChargeConceptName | 'ALL'>('concepto', ['ALL', ...CHARGE_CONCEPTS], 'ALL'),
};

const EMPTY: Partial<Record<ChargeStatusFilter, string>> = {
  OVERDUE: 'No hay cuotas vencidas. ¡Todo al día!',
  OPEN: 'No hay cuotas por cobrar.',
};

/** Charges of the active site (`GET /charges`): overdue first, as the default view. */
export function ChargesPanel({
  onPay,
  onPlan,
  onWaive,
  onReminded,
}: {
  onPay?: (charge: ChargeDto) => void;
  onPlan?: (charge: ChargeDto) => void;
  onWaive?: (charge: ChargeDto) => void;
  /** F16 · `billing.remind` (the three admin roles): debt emails to every overdue student. */
  onReminded?: (message: string) => void;
}) {
  const { siteId, sites } = useActiveSite();
  const params = useListParams(LIST);
  const { status, concept } = params.values;
  const { page, setPage } = params;
  const [pageSize, setPageSize] = usePageSize();
  const list = useChargesList({ status, concept, page, pageSize });
  useClampPage(page, list.data?.total, pageSize, setPage);
  const codeOf = (id: string) =>
    siteId === null && sites.length > 1 ? sites.find((s) => s.id === id)?.code : undefined;

  return (
    <section className="space-y-3" aria-label="Cuotas y cargos">
      <div className="flex flex-wrap items-center gap-3">
        <FilterChips
          legend="Estado de la cuota"
          options={STATUS_OPTIONS}
          value={status}
          onChange={(value) => params.set({ status: value })}
        />
        <Select
          aria-label="Concepto"
          className="w-auto"
          value={concept}
          onChange={(e) => params.set({ concept: e.target.value as ChargeConceptName | 'ALL' })}
        >
          <option value="ALL">Todos los conceptos</option>
          {CHARGE_CONCEPTS.map((c) => (
            <option key={c} value={c}>
              {CONCEPT_LABELS[c]}
            </option>
          ))}
        </Select>
      </div>
      {onReminded && status === 'OVERDUE' ? <DebtRemindersAction onDone={onReminded} /> : null}
      {list.isPending ? (
        <div className="flex justify-center py-10 text-heading">
          <Spinner className="size-8" label="Cargando cuotas" />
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
          {(concept === 'ALL' ? EMPTY[status] : undefined) ??
            'Ninguna cuota coincide con los filtros.'}
        </p>
      ) : (
        <div className="space-y-4">
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {list.data.items.map((charge) => (
              <ChargeRow
                key={charge.id}
                charge={charge}
                showStudent
                siteCode={codeOf(charge.siteId)}
                onPay={onPay ? () => onPay(charge) : undefined}
                onPlan={onPlan ? () => onPlan(charge) : undefined}
                onWaive={onWaive ? () => onWaive(charge) : undefined}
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
