'use client';

import { can, type FeePlanDto } from '@alq/shared';
import { Archive, ArchiveRestore, ArrowLeft, Pencil, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { FilterChips } from '@/components/filter-chips';
import { Pagination } from '@/components/pagination';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useSession } from '@/lib/auth/session-context';
import {
  type FeePlansListParams,
  useFeePlansList,
  useUpdateFeePlan,
} from '@/lib/catalog/fee-plans-api';
import { BILLING_MODE_LABELS } from '@/lib/catalog/labels';
import { GROUPS_HREF } from '@/lib/catalog/links';
import { formatMoney } from '@/lib/format';
import { enumParam, useClampPage, useListParams, useSessionText } from '@/lib/layout/list-params';
import { usePageSize } from '@/lib/layout/page-size';
import { useActiveSite } from '@/lib/site/site-context';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { FeePlanDialog } from './fee-plan-dialog';

const STATE_OPTIONS: readonly { value: FeePlansListParams['state']; label: string }[] = [
  { value: 'active', label: 'Activos' },
  { value: 'inactive', label: 'Archivados' },
  { value: 'all', label: 'Todos' },
];

/** F19 · page and filter in the URL; the search text stays in this tab. */
const LIST = {
  state: enumParam(
    'estado',
    STATE_OPTIONS.map((o) => o.value),
    'active',
  ),
};

type Editing = { plan: FeePlanDto | null } | null;

/** Fee plans of the active site (B7/B10). Plans are archived, never deleted. */
export function FeePlansScreen() {
  const me = useSession();
  const canWrite = can(me.role, 'groups', 'write');
  const { siteId, site, sites, fixed } = useActiveSite();
  const [q, setQ] = useSessionText('planes');
  const params = useListParams(LIST);
  const { state } = params.values;
  const { page, setPage } = params;
  const [pageSize, setPageSize] = usePageSize();
  const search = useDebouncedValue(q, 300);
  const list = useFeePlansList({ q: search, state, page, pageSize });
  useClampPage(page, list.data?.total, pageSize, setPage);
  const [editing, setEditing] = useState<Editing>(null);
  const [archiving, setArchiving] = useState<FeePlanDto | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const archive = useUpdateFeePlan();
  const done = (message: string) => {
    setEditing(null);
    setArchiving(null);
    setNotice(message);
  };
  const reactivate = archiving ? !archiving.isActive : false;

  return (
    <div className="space-y-5">
      <Link
        href={GROUPS_HREF}
        className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Grupos y horarios
      </Link>
      <header data-tour="page-header" className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">
            Planes de cuota
          </h1>
          <p className="text-muted">
            {site ? `Local ${site.code} · ${site.name}` : 'Todos los locales a tu cargo'}
          </p>
        </div>
        {canWrite ? (
          <Button data-tour="page-action" onClick={() => setEditing({ plan: null })}>
            <Plus aria-hidden="true" />
            Nuevo plan
          </Button>
        ) : null}
      </header>
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      <div
        data-tour="page-filters"
        className="space-y-3 xl:flex xl:flex-wrap xl:items-center xl:gap-x-6 xl:gap-y-3 xl:space-y-0"
      >
        <div className="relative max-w-md xl:w-96 xl:flex-none">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
          />
          <Input
            type="search"
            aria-label="Buscar plan por nombre"
            placeholder="Nombre del plan"
            value={q}
            maxLength={80}
            onChange={(event) => {
              setQ(event.target.value);
              params.resetPage();
            }}
            className="pl-9"
          />
        </div>
        <FilterChips
          legend="Estado del plan"
          options={STATE_OPTIONS}
          value={state}
          onChange={(value) => params.set({ state: value })}
        />
      </div>

      {list.isPending ? (
        <div className="flex justify-center py-10 text-heading">
          <Spinner className="size-8" label="Cargando planes" />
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
          {search || state !== 'all'
            ? 'Ningún plan coincide con los filtros.'
            : 'Todavía no hay planes. Crea la mensualidad del local para poder cobrar.'}
        </p>
      ) : (
        <div className="space-y-4">
          <ul
            data-tour="page-list"
            className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface"
          >
            {list.data.items.map((plan) => (
              <li key={plan.id} className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold break-words text-heading">{plan.name}</span>
                    <span className="font-semibold text-ink">{formatMoney(plan.amount)}</span>
                    {plan.isActive ? null : <Badge tone="muted">Archivado</Badge>}
                    {!fixed && siteId === null ? (
                      <Badge tone="neutral" title={plan.site.name}>
                        {plan.site.code}
                      </Badge>
                    ) : null}
                  </p>
                  <p className="text-sm text-muted">
                    {BILLING_MODE_LABELS[plan.billingMode]}
                    {plan.dueDay ? ` · vence el día ${plan.dueDay}` : ''} ·{' '}
                    {plan.openEnrollments === 1
                      ? '1 matrícula abierta'
                      : `${plan.openEnrollments} matrículas abiertas`}
                  </p>
                  {plan.description ? <p className="text-sm text-ink">{plan.description}</p> : null}
                </div>
                {canWrite ? (
                  <div className="flex gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setEditing({ plan })}>
                      <Pencil aria-hidden="true" />
                      Editar
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        archive.reset();
                        setArchiving(plan);
                      }}
                    >
                      {plan.isActive ? (
                        <Archive aria-hidden="true" />
                      ) : (
                        <ArchiveRestore aria-hidden="true" />
                      )}
                      {plan.isActive ? 'Archivar' : 'Reactivar'}
                    </Button>
                  </div>
                ) : null}
              </li>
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

      {canWrite ? (
        <FeePlanDialog
          open={editing !== null}
          plan={editing?.plan ?? null}
          defaultSiteId={siteId ?? (sites.length === 1 ? (sites[0]?.id ?? null) : null)}
          sites={sites}
          onClose={() => setEditing(null)}
          onSaved={done}
        />
      ) : null}
      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(open) => {
          if (!open) setArchiving(null);
        }}
        title={reactivate ? 'Reactivar plan' : 'Archivar plan'}
        confirmLabel={reactivate ? 'Reactivar' : 'Archivar'}
        pending={archive.isPending}
        error={archive.error}
        onConfirm={() => {
          if (!archiving) return;
          archive.mutate(
            { id: archiving.id, input: { isActive: reactivate } },
            {
              onSuccess: (saved) =>
                done(
                  reactivate
                    ? `El plan ${saved.name} está activo otra vez.`
                    : `Se archivó el plan ${saved.name}.`,
                ),
            },
          );
        }}
      >
        {reactivate ? (
          <p>{archiving?.name} se podrá elegir otra vez al matricular.</p>
        ) : (
          <p>
            {archiving?.name} ya no se podrá elegir en matrículas nuevas. Las matrículas que ya lo
            usan siguen pagando con él hasta que les cambies el plan.
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}
