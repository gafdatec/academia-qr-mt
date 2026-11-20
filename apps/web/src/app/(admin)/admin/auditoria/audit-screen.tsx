'use client';

import { AUDIT_ACTIONS, type AuditActionName, can } from '@alq/shared';
import { ShieldAlert, X } from 'lucide-react';
import { useState } from 'react';
import { Pagination } from '@/components/pagination';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { type AuditLogItem, useAuditLogs } from '@/lib/audit/audit-api';
import { actorLabel, ENTITY_LABELS, entityLabel } from '@/lib/audit/labels';
import { useSession } from '@/lib/auth/session-context';
import { formatCount } from '@/lib/format';
import {
  dateParam,
  enumParam,
  idParam,
  useClampPage,
  useListParams,
} from '@/lib/layout/list-params';
import { usePageSize } from '@/lib/layout/page-size';
import { useSiteOptions } from '@/lib/sites/sites-api';
import { AuditDetail } from './audit-detail';
import { AuditFilters, type AuditFilterValues } from './audit-filters';
import { AuditRow } from './audit-row';

/**
 * F19 · filters and page in the URL. The "Historial de…" / "Usuario: …" chips are not (their
 * text has a person's name): they last while the screen is open.
 */
const LIST = {
  action: enumParam<AuditActionName | 'ALL'>('accion', ['ALL', ...AUDIT_ACTIONS], 'ALL'),
  entity: enumParam('sobre', ['ALL', ...Object.keys(ENTITY_LABELS)], 'ALL'),
  siteId: idParam('local', null),
  from: dateParam('desde'),
  to: dateParam('hasta'),
};

/**
 * `/admin/auditoria` (F11 on B4 `GET /audit-logs`): who did what, when and where. SYSTEM_ADMIN
 * and GENERAL_ADMIN only (`audit.read`): the sidebar hides it for the others and the API
 * answers 403. Read-only: the audit trail is append-only.
 */
export function AuditScreen() {
  const me = useSession();
  if (!can(me.role, 'audit', 'read')) {
    return (
      <div className="mx-auto max-w-lg space-y-3 rounded-xl border border-line bg-surface p-8 text-center">
        <ShieldAlert aria-hidden="true" className="mx-auto size-10 text-accent" />
        <h1 className="text-xl font-bold text-heading">Sin acceso</h1>
        <p className="text-muted">
          Solo el administrador del sistema y el administrador general revisan la auditoría.
        </p>
      </div>
    );
  }
  return <AuditLog />;
}

interface Pinned {
  /** Text of the chip ("Historial de: Alumno", "Usuario: Ana Pérez"). */
  label: string;
  entity?: string;
  entityId?: string;
  actorId?: string;
}

function AuditLog() {
  const params = useListParams(LIST);
  const filters: AuditFilterValues = params.values;
  const { page, setPage } = params;
  const [pageSize, setPageSize] = usePageSize();
  const [pinned, setPinned] = useState<Pinned | null>(null);
  const [open, setOpen] = useState<AuditLogItem | null>(null);
  // Only real dates reach the URL; a reversed range is ignored until fixed.
  const okFrom = filters.from;
  const okTo = filters.to && (!okFrom || filters.to >= okFrom) ? filters.to : '';
  const list = useAuditLogs({
    ...filters,
    entity: pinned?.entity ?? filters.entity,
    entityId: pinned?.entityId ?? null,
    actorId: pinned?.actorId ?? null,
    from: okFrom,
    to: okTo,
    page,
    pageSize,
  });
  useClampPage(page, list.data?.total, pageSize, setPage);
  const sites = useSiteOptions();
  const siteName = (id: string | null) =>
    id ? (sites.data?.find((s) => s.id === id)?.name ?? null) : null;

  const pin = (next: Pinned) => {
    setPinned(next);
    setOpen(null);
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">Auditoría</h1>
        <p className="text-muted">
          Registro de lo que se hizo en el sistema: quién, qué, cuándo y dónde. No se puede
          modificar ni borrar.
        </p>
      </header>

      <section className="space-y-3" aria-label="Registro de auditoría">
        <AuditFilters
          values={filters}
          sites={sites.data ?? []}
          okFrom={okFrom}
          onChange={(patch) => params.set(patch)}
        />

        {pinned ? (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className="rounded-full bg-accent-soft px-3 py-1 font-semibold text-heading">
              {pinned.label}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setPinned(null);
                setPage(1);
              }}
            >
              <X aria-hidden="true" />
              Quitar filtro
            </Button>
          </p>
        ) : null}

        {list.isPending ? (
          <div className="flex justify-center py-10 text-heading">
            <Spinner className="size-8" label="Cargando auditoría" />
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
            No hay registros con esos filtros.
          </p>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-muted" aria-live="polite">
              {formatCount(list.data.total)} {list.data.total === 1 ? 'registro' : 'registros'}
            </p>
            <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
              {list.data.items.map((item) => (
                <AuditRow
                  key={item.id}
                  item={item}
                  siteName={siteName(item.siteId)}
                  onOpen={() => setOpen(item)}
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

      <AuditDetail
        item={open}
        siteName={open ? siteName(open.siteId) : null}
        onClose={() => setOpen(null)}
        onRecordHistory={(item) =>
          pin({
            label: `Historial de: ${entityLabel(item.entity)}`,
            entity: item.entity,
            entityId: item.entityId ?? undefined,
          })
        }
        onActorOnly={(item) =>
          pin({ label: `Usuario: ${actorLabel(item)}`, actorId: item.actorId ?? undefined })
        }
      />
    </div>
  );
}
