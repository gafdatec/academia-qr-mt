'use client';

import { can } from '@alq/shared';
import { ShieldX, Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Pagination } from '@/components/pagination';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { ROLE_LABELS } from '@/lib/auth/routes';
import { useSession } from '@/lib/auth/session-context';
import { type DeviceDto, useDevicesList, useRevokeDevice } from '@/lib/devices/devices-api';
import { formatDateTime, formatRelative } from '@/lib/format';
import { flagParam, useClampPage, useListParams } from '@/lib/layout/list-params';
import { usePageSize } from '@/lib/layout/page-size';
import { localDevice } from '@/lib/offline/device';
import { useActiveSite } from '@/lib/site/site-context';

/** F19 · filter and page in the URL (a page past the end jumps to the last one). */
const LIST = { includeRevoked: flagParam('bloqueados') };

/**
 * `/admin/dispositivos` (F7): phones that take attendance offline. SITE_ADMIN sees its own,
 * SYSTEM/GENERAL all; only SYSTEM_ADMIN revokes (lost or stolen phone): from then on the API
 * refuses its roster and its pending batches (B9).
 */
export function DevicesScreen() {
  const me = useSession();
  const { siteId } = useActiveSite();
  const params = useListParams(LIST);
  const { includeRevoked } = params.values;
  const { page, setPage } = params;
  const [pageSize, setPageSize] = usePageSize();
  const [revoking, setRevoking] = useState<DeviceDto | null>(null);
  const [thisDevice, setThisDevice] = useState<string | null>(null);
  const list = useDevicesList({ siteId, includeRevoked, page, pageSize });
  useClampPage(page, list.data?.total, pageSize, setPage);
  const revoke = useRevokeDevice();
  const canRevoke = can(me.role, 'devices', 'revoke');

  useEffect(() => {
    let alive = true;
    void localDevice(me.id).then((d) => {
      if (alive) setThisDevice(d?.deviceId ?? null);
    });
    return () => {
      alive = false;
    };
  }, [me.id]);

  const items = list.data?.items ?? [];
  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-heading">Dispositivos</h1>
        <p className="text-muted">
          Celulares que toman asistencia sin conexión. Si uno se pierde, bloquéalo: sus lecturas
          pendientes ya no se aceptarán.
        </p>
      </header>
      <Checkbox
        label="Ver bloqueados"
        checked={includeRevoked}
        onChange={(e) => params.set({ includeRevoked: e.target.checked })}
      />
      {list.isError ? <Alert tone="error">{errorMessage(list.error)}</Alert> : null}
      {list.isPending ? <Spinner label="Cargando dispositivos" /> : null}
      {list.isSuccess && items.length === 0 ? (
        <p className="text-muted">No hay dispositivos registrados.</p>
      ) : null}
      {items.length > 0 ? (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {items.map((d) => (
            <li key={d.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 gap-3">
                <Smartphone aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-accent" />
                <div className="min-w-0 space-y-0.5 text-sm">
                  <p className="font-semibold text-ink">
                    {d.label}
                    {d.id === thisDevice ? (
                      <Badge tone="neutral" className="ml-2">
                        Este celular
                      </Badge>
                    ) : null}
                  </p>
                  <p className="text-muted">
                    {d.user.firstName} {d.user.lastName} · {ROLE_LABELS[d.user.role]}
                    {d.site ? ` · ${d.site.code} ${d.site.name}` : null}
                  </p>
                  <p className="text-muted">
                    Último uso:{' '}
                    {d.lastSeenAt ? (
                      <time dateTime={d.lastSeenAt} title={formatDateTime(d.lastSeenAt)}>
                        {formatRelative(d.lastSeenAt)}
                      </time>
                    ) : (
                      'nunca'
                    )}
                    {' · '}Última sincronización:{' '}
                    {d.lastSyncAt ? formatDateTime(d.lastSyncAt) : 'nunca'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {d.revokedAt ? (
                  <Badge tone="danger">Bloqueado</Badge>
                ) : (
                  <Badge tone="success">Activo</Badge>
                )}
                {canRevoke && !d.revokedAt ? (
                  <Button size="sm" variant="secondary" onClick={() => setRevoking(d)}>
                    <ShieldX aria-hidden="true" />
                    Bloquear
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <Pagination
        page={page}
        pageSize={pageSize}
        total={list.data?.total ?? 0}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          params.resetPage();
        }}
      />
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRevoking(null);
            revoke.reset();
          }
        }}
        title="Bloquear dispositivo"
        confirmLabel="Bloquear"
        danger
        pending={revoke.isPending}
        error={revoke.error}
        onConfirm={() => {
          if (!revoking) return;
          revoke.mutate(revoking.id, { onSuccess: () => setRevoking(null) });
        }}
      >
        <p>
          {revoking
            ? `${revoking.label} de ${revoking.user.firstName} ${revoking.user.lastName}. `
            : null}
          No podrá descargar la copia del local ni enviar lecturas guardadas sin conexión. No se
          puede deshacer. Si el celular se perdió o lo robaron, restablece también la contraseña del
          usuario para cerrar sus sesiones.
        </p>
      </ConfirmDialog>
    </div>
  );
}
