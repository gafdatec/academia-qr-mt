'use client';

import { can, type SiteDto, type SiteStatus } from '@alq/shared';
import { Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { FilterChips } from '@/components/filter-chips';
import { Pagination } from '@/components/pagination';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useSession } from '@/lib/auth/session-context';
import {
  enumParam,
  flagParam,
  useClampPage,
  useListParams,
  useSessionText,
} from '@/lib/layout/list-params';
import { usePageSize } from '@/lib/layout/page-size';
import { useDeleteSite, useRestoreSite, useSitesList } from '@/lib/sites/sites-api';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { SiteCard } from './site-card';
import { SiteDetailsDialog } from './site-details-dialog';
import { SiteFormDialog } from './site-form-dialog';

const STATUS_FILTERS: readonly { value: SiteStatus | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'Todos' },
  { value: 'ACTIVE', label: 'Activos' },
  { value: 'INACTIVE', label: 'Inactivos' },
];

/** F19 · page and filters in the URL; the search text stays in this tab. */
const LIST = {
  status: enumParam(
    'estado',
    STATUS_FILTERS.map((o) => o.value),
    'ALL',
  ),
  includeDeleted: flagParam('eliminados'),
};

/**
 * Sites (B5). Every staff role can read (a SITE_ADMIN sees only its own sites, filtered by the
 * API); only SYSTEM_ADMIN gets create/edit/delete/restore and the deleted ones.
 */
export function SitesScreen() {
  const me = useSession();
  const canWrite = can(me.role, 'sites', 'write');
  const [q, setQ] = useSessionText('locales');
  const params = useListParams(LIST);
  const { status, includeDeleted } = params.values;
  const { page, setPage } = params;
  const [pageSize, setPageSize] = usePageSize();
  const search = useDebouncedValue(q, 300);
  const list = useSitesList({
    q: search,
    status,
    includeDeleted: canWrite && includeDeleted,
    page,
    pageSize,
  });
  useClampPage(page, list.data?.total, pageSize, setPage);

  const [viewing, setViewing] = useState<SiteDto | null>(null);
  const [editing, setEditing] = useState<SiteDto | 'new' | null>(null);
  const [deleting, setDeleting] = useState<SiteDto | null>(null);
  const [restoring, setRestoring] = useState<SiteDto | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const remove = useDeleteSite();
  const restore = useRestoreSite();

  return (
    <div className="space-y-5">
      <header data-tour="page-header" className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">Locales</h1>
          <p className="text-muted">
            {canWrite
              ? 'Sedes de la academia, su ubicación y sus reglas de asistencia y pagos.'
              : 'Sedes de la academia a las que tienes acceso.'}
          </p>
        </div>
        {canWrite ? (
          <Button data-tour="page-action" onClick={() => setEditing('new')}>
            <Plus aria-hidden="true" />
            Nuevo local
          </Button>
        ) : null}
      </header>

      {notice ? <Alert tone="success">{notice}</Alert> : null}

      <div
        data-tour="page-filters"
        className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center"
      >
        <div className="relative sm:w-72">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
          />
          <Input
            type="search"
            aria-label="Buscar local por nombre, código o distrito"
            placeholder="Nombre, código o distrito"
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
          legend="Filtrar por estado"
          options={STATUS_FILTERS}
          value={status}
          onChange={(value) => params.set({ status: value })}
        />
        {canWrite ? (
          <Checkbox
            label="Ver eliminados"
            checked={includeDeleted}
            onChange={(event) => params.set({ includeDeleted: event.target.checked })}
          />
        ) : null}
      </div>

      {list.isPending ? (
        <div className="flex justify-center py-10 text-heading">
          <Spinner className="size-8" label="Cargando locales" />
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
          {search || status !== 'ALL'
            ? 'Ningún local coincide con la búsqueda.'
            : 'Aún no hay locales.'}
        </p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted" aria-live="polite">
            {list.data.total === 1 ? '1 local' : `${list.data.total} locales`}
          </p>
          <ul data-tour="page-list" className="grid gap-3 sm:grid-cols-2">
            {list.data.items.map((site) => (
              <li key={site.id}>
                <SiteCard
                  site={site}
                  actions={{
                    onView: setViewing,
                    onEdit: canWrite ? setEditing : undefined,
                    onDelete: canWrite
                      ? (s) => {
                          remove.reset();
                          setDeleting(s);
                        }
                      : undefined,
                    onRestore: canWrite
                      ? (s) => {
                          restore.reset();
                          setRestoring(s);
                        }
                      : undefined,
                  }}
                />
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

      <SiteDetailsDialog
        site={viewing}
        onOpenChange={(open) => {
          if (!open) setViewing(null);
        }}
        onEdit={
          canWrite
            ? (site) => {
                setViewing(null);
                setEditing(site);
              }
            : undefined
        }
      />
      {canWrite ? (
        <>
          <SiteFormDialog
            target={editing}
            onClose={() => setEditing(null)}
            onSaved={(message) => {
              setEditing(null);
              setNotice(message);
            }}
          />
          <ConfirmDialog
            open={deleting !== null}
            onOpenChange={(open) => {
              if (!open) setDeleting(null);
            }}
            title="Eliminar local"
            confirmLabel="Eliminar"
            danger
            pending={remove.isPending}
            error={remove.error}
            onConfirm={() => {
              if (!deleting) return;
              remove.mutate(deleting.id, {
                onSuccess: () => {
                  setNotice(
                    `Se eliminó el local ${deleting.name}. Puedes restaurarlo desde "Ver eliminados".`,
                  );
                  setDeleting(null);
                },
              });
            }}
          >
            <p>
              ¿Eliminar <strong>{deleting?.name}</strong>? Dejará de aparecer en el sistema y sus
              administradores perderán el acceso a él. Solo se puede eliminar un local sin alumnos
              activos.
            </p>
          </ConfirmDialog>
          <ConfirmDialog
            open={restoring !== null}
            onOpenChange={(open) => {
              if (!open) setRestoring(null);
            }}
            title="Restaurar local"
            confirmLabel="Restaurar"
            pending={restore.isPending}
            error={restore.error}
            onConfirm={() => {
              if (!restoring) return;
              restore.mutate(restoring.id, {
                onSuccess: (site) => {
                  setNotice(`Se restauró ${site.name} como inactivo. Actívalo al editarlo.`);
                  setRestoring(null);
                },
              });
            }}
          >
            <p>
              <strong>{restoring?.name}</strong> volverá como <strong>inactivo</strong>. Cuando esté
              listo, edítalo y cámbialo a activo.
            </p>
          </ConfirmDialog>
        </>
      ) : null}
    </div>
  );
}
