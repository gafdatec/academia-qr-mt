'use client';

import { type ClassCancellationDto, can } from '@alq/shared';
import { CalendarX2, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ReasonDialog } from '@/components/billing/reason-dialog';
import { CancelClassDialog } from '@/components/catalog/cancel-class-dialog';
import { Pagination } from '@/components/pagination';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useActiveGroups } from '@/lib/attendance/attendance-api';
import { useSession } from '@/lib/auth/session-context';
import { useCancellationsList, useRevokeCancellation } from '@/lib/billing/cancellations-api';
import { groupRecordHref } from '@/lib/catalog/links';
import { formatDateTime, formatLongDate } from '@/lib/format';
import { flagParam, idParam, useClampPage, useListParams } from '@/lib/layout/list-params';
import { usePageSize } from '@/lib/layout/page-size';
import { fullName } from '@/lib/people/labels';
import { useActiveSite } from '@/lib/site/site-context';

/** F19 · filters and page in the URL. */
const LIST = { groupId: idParam('grupo', ''), includeRevoked: flagParam('revertidas') };

/** `/admin/clases-canceladas` (B10): classes cancelled by the academy and their credits. */
export function CancellationsScreen() {
  const me = useSession();
  const canWrite = can(me.role, 'attendance', 'write');
  const { site } = useActiveSite();
  const groups = useActiveGroups();
  const params = useListParams(LIST);
  const { groupId, includeRevoked } = params.values;
  const { page, setPage } = params;
  const [pageSize, setPageSize] = usePageSize();
  const list = useCancellationsList({ groupId, includeRevoked, page, pageSize });
  useClampPage(page, list.data?.total, pageSize, setPage);
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ClassCancellationDto | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const revoke = useRevokeCancellation();
  const groupOptions = groups.data?.items ?? [];

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">
            Clases canceladas
          </h1>
          <p className="text-muted">
            {site ? `Local ${site.code} · ${site.name}` : 'Todos los locales a tu cargo'} · cada
            cancelación da una clase de recuperación a los alumnos del grupo.
          </p>
        </div>
        {canWrite ? (
          <Button onClick={() => setCreating(true)} disabled={groupOptions.length === 0}>
            <CalendarX2 aria-hidden="true" />
            Cancelar clase
          </Button>
        ) : null}
      </header>
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      <div className="flex flex-wrap items-center gap-4">
        <Select
          aria-label="Grupo"
          className="w-auto"
          value={groupId}
          onChange={(e) => params.set({ groupId: e.target.value })}
        >
          <option value="">Todos los grupos</option>
          {groupOptions.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </Select>
        <Checkbox
          label="Mostrar las revertidas"
          checked={includeRevoked}
          onChange={(e) => params.set({ includeRevoked: e.target.checked })}
        />
      </div>

      {list.isPending ? (
        <div className="flex justify-center py-10 text-heading">
          <Spinner className="size-8" label="Cargando clases canceladas" />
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
          No hay clases canceladas.
        </p>
      ) : (
        <div className="space-y-4">
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {list.data.items.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <Link
                      href={groupRecordHref(c.group.id)}
                      className="font-semibold text-heading underline-offset-2 hover:underline"
                    >
                      {c.group.name}
                    </Link>
                    <span className="text-ink first-letter:uppercase">
                      {formatLongDate(c.sessionDate)}
                    </span>
                    <Badge tone="neutral">
                      {c.slot ? `${c.slot.startTime}–${c.slot.endTime}` : 'Todo el día'}
                    </Badge>
                    {c.revokedAt ? <Badge tone="muted">Revertida</Badge> : null}
                  </p>
                  <p className="text-sm text-ink">{c.reason}</p>
                  <p className="text-sm text-muted">
                    {c.creditsGranted} {c.creditsGranted === 1 ? 'recuperación' : 'recuperaciones'}{' '}
                    · {c.creditsUsed} {c.creditsUsed === 1 ? 'usada' : 'usadas'}
                    {c.createdBy ? ` · por ${fullName(c.createdBy)}` : ''} ·{' '}
                    {formatDateTime(c.createdAt)}
                  </p>
                  {c.revokedAt && c.revokeReason ? (
                    <p className="text-sm text-muted">Revertida: {c.revokeReason}</p>
                  ) : null}
                </div>
                {canWrite && !c.revokedAt ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      revoke.reset();
                      setRevoking(c);
                    }}
                  >
                    <Undo2 aria-hidden="true" />
                    Revertir
                  </Button>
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
        <>
          <CancelClassDialog
            open={creating}
            group={null}
            groups={groupOptions}
            onClose={() => setCreating(false)}
            onSaved={(c) => {
              setCreating(false);
              setNotice(
                `Se canceló la clase de ${c.group.name} del ${formatLongDate(c.sessionDate)}: ${c.creditsGranted} ${c.creditsGranted === 1 ? 'clase de recuperación entregada' : 'clases de recuperación entregadas'}.`,
              );
            }}
          />
          <ReasonDialog
            open={revoking !== null}
            title="Revertir cancelación"
            confirmLabel="Revertir"
            hint="Queda en la auditoría. Ejemplo: al final sí hubo clase."
            pending={revoke.isPending}
            error={revoke.error}
            onClose={() => setRevoking(null)}
            onConfirm={(reason) => {
              if (!revoking) return;
              revoke.mutate(
                { id: revoking.id, input: { reason } },
                {
                  onSuccess: (c) => {
                    setRevoking(null);
                    setNotice(
                      `Se revirtió la cancelación de ${c.group.name}. Las recuperaciones no usadas se anularon.`,
                    );
                  },
                },
              );
            }}
          >
            <p>
              Las clases de recuperación que aún no se usaron se anularán. Las que ya se usaron se
              conservan (esa clase sí se dio).
            </p>
          </ReasonDialog>
        </>
      ) : null}
    </div>
  );
}
