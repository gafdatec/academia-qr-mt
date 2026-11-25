'use client';

import { can, type GroupDto } from '@alq/shared';
import { ArrowLeft, CalendarCheck, CalendarX2, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { CancelClassDialog } from '@/components/catalog/cancel-class-dialog';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { RecordNotFound } from '@/components/people/record-not-found';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage, isApiError } from '@/lib/api/errors';
import { rollCallHref } from '@/lib/attendance/labels';
import { useSession } from '@/lib/auth/session-context';
import { CANCELLATIONS_HREF } from '@/lib/billing/labels';
import { useDeleteGroup, useGroup, useRestoreGroup } from '@/lib/catalog/groups-api';
import { birthYearsLabel, occupancyLabel } from '@/lib/catalog/labels';
import { GROUPS_HREF } from '@/lib/catalog/links';
import { formatDateTime } from '@/lib/format';
import { useListHref } from '@/lib/layout/list-params';
import { formatCalendarDate } from '@/lib/people/labels';
import { readRecordId } from '@/lib/people/record-links';
import { GroupStatusBadges } from '../group-row';
import { GroupEditDialog } from './group-edit-dialog';
import { GroupRoster } from './group-roster';
import { GroupSchedules } from './group-schedules';

/** `/admin/grupos/ficha?id=…` (static page; the id is validated before any request). */
export function GroupRecordPage() {
  const id = readRecordId(useSearchParams());
  const record = useGroup(id);
  if (id === null || (record.isError && isApiError(record.error) && record.error.status === 404)) {
    return (
      <RecordNotFound backHref={GROUPS_HREF}>
        No encontramos este grupo. Puede que haya sido eliminado o que pertenezca a un local que no
        tienes a cargo.
      </RecordNotFound>
    );
  }
  if (record.isPending) {
    return (
      <div className="flex justify-center py-16 text-heading">
        <Spinner className="size-8" label="Cargando ficha" />
      </div>
    );
  }
  if (record.isError) {
    return (
      <Alert tone="error">
        <p>{errorMessage(record.error)}</p>
        <Button variant="secondary" size="sm" onClick={() => record.refetch()}>
          Reintentar
        </Button>
      </Alert>
    );
  }
  return <GroupRecord group={record.data} />;
}

function GroupRecord({ group }: { group: GroupDto }) {
  const me = useSession();
  const router = useRouter();
  // F19: back to the list with the page and filters it was left on
  const backHref = useListHref(GROUPS_HREF);
  const deleted = group.deletedAt !== null;
  const canWrite = can(me.role, 'groups', 'write') && !deleted;
  const canCancel =
    can(me.role, 'attendance', 'write') &&
    !deleted &&
    group.status === 'ACTIVE' &&
    group.schedules.length > 0;
  const [cancelling, setCancelling] = useState(false);
  const [notice, setNotice] = useState<ReactNode>(null);
  const [editing, setEditing] = useState<GroupDto | null>(null);
  const [confirm, setConfirm] = useState<'delete' | 'restore' | null>(null);
  const remove = useDeleteGroup();
  const restore = useRestoreGroup();
  const current = confirm === 'restore' ? restore : remove;
  const years = birthYearsLabel(group);
  const done = (message: string) => {
    setEditing(null);
    setNotice(message);
  };

  const onConfirm = () => {
    if (confirm === 'restore') {
      restore.mutate(group.id, {
        onSuccess: () => {
          setConfirm(null);
          done(`Se restauró el grupo ${group.name}. Quedó inactivo: actívalo para matricular.`);
        },
      });
    } else {
      remove.mutate(group.id, { onSuccess: () => router.push(backHref) });
    }
  };

  return (
    <div className="space-y-5">
      <Link
        href={backHref}
        className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Grupos y horarios
      </Link>
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {deleted && group.deletedAt ? (
        <Alert tone="error">
          <p>Este grupo fue eliminado el {formatDateTime(group.deletedAt)}.</p>
        </Alert>
      ) : null}

      <section
        data-tour="record-header"
        className="space-y-3 rounded-xl border border-line bg-surface p-5 xl:p-4"
      >
        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight break-words text-heading">
            {group.name}
          </h1>
          <p className="flex flex-wrap items-center gap-2">
            {group.category ? <Badge tone="neutral">{group.category}</Badge> : null}
            <GroupStatusBadges group={group} />
            <Badge tone="neutral" title={group.site.name}>
              {group.site.code} · {group.site.name}
            </Badge>
          </p>
        </div>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
          <Item label="Alumnos">{occupancyLabel(group)}</Item>
          <Item label="Año de nacimiento">{years ?? 'Sin rango'}</Item>
          <Item label="Profesor">{group.coachName ?? '—'}</Item>
        </dl>
        <div data-tour="record-actions" className="flex flex-wrap gap-2">
          {deleted ? null : (
            <Button asChild variant="secondary" size="sm">
              <Link href={rollCallHref(group.id)}>
                <CalendarCheck aria-hidden="true" />
                Lista de asistencia
              </Link>
            </Button>
          )}
          {canCancel ? (
            <Button variant="secondary" size="sm" onClick={() => setCancelling(true)}>
              <CalendarX2 aria-hidden="true" />
              Cancelar clase
            </Button>
          ) : null}
          {canWrite ? (
            <>
              <Button variant="secondary" size="sm" onClick={() => setEditing(group)}>
                <Pencil aria-hidden="true" />
                Editar
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={group.openEnrollments > 0}
                title={
                  group.openEnrollments > 0
                    ? 'Tiene matrículas abiertas: finalízalas antes de eliminarlo'
                    : undefined
                }
                onClick={() => setConfirm('delete')}
              >
                <Trash2 aria-hidden="true" />
                Eliminar
              </Button>
            </>
          ) : null}
          {deleted && me.role === 'SYSTEM_ADMIN' ? (
            <Button variant="secondary" size="sm" onClick={() => setConfirm('restore')}>
              <RotateCcw aria-hidden="true" />
              Restaurar
            </Button>
          ) : null}
        </div>
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-5 2xl:grid-cols-3">
        <div className="rounded-xl border border-line bg-surface p-5 lg:col-span-2 xl:p-4 2xl:col-span-1">
          <GroupSchedules group={group} canWrite={canWrite} onDone={done} />
        </div>
        <div className="rounded-xl border border-line bg-surface p-5 lg:col-span-3 xl:p-4 2xl:col-span-2">
          <GroupRoster group={group} canWrite={canWrite} onDone={done} />
        </div>
      </div>

      {canWrite ? (
        <GroupEditDialog group={editing} onClose={() => setEditing(null)} onSaved={done} />
      ) : null}
      {canCancel ? (
        <CancelClassDialog
          open={cancelling}
          group={group}
          groups={[]}
          onClose={() => setCancelling(false)}
          onSaved={(c) => {
            setCancelling(false);
            setNotice(
              <>
                Se canceló la clase del {formatCalendarDate(c.sessionDate)}
                {c.slot ? ` (${c.slot.startTime}–${c.slot.endTime})` : ''}:{' '}
                {c.creditsGranted === 1
                  ? '1 alumno recibió una clase de recuperación'
                  : `${c.creditsGranted} alumnos recibieron una clase de recuperación`}
                .{' '}
                <Link href={CANCELLATIONS_HREF} className="font-semibold underline">
                  Ver clases canceladas
                </Link>
              </>,
            );
          }}
        />
      ) : null}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) {
            setConfirm(null);
            remove.reset();
            restore.reset();
          }
        }}
        title={confirm === 'restore' ? 'Restaurar grupo' : 'Eliminar grupo'}
        confirmLabel={confirm === 'restore' ? 'Restaurar' : 'Eliminar'}
        danger={confirm !== 'restore'}
        pending={current.isPending}
        error={current.error}
        onConfirm={onConfirm}
      >
        {confirm === 'restore' ? (
          <p>{group.name} volverá a la lista como inactivo, con sus horarios.</p>
        ) : (
          <p>
            {group.name} saldrá de las listas. Las asistencias y matrículas finalizadas se
            conservan. Si solo deja de funcionar por un tiempo, mejor cámbialo a{' '}
            <strong>Inactivo</strong>.
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="font-semibold text-ink">{label}</dt>
      <dd className="text-muted">{children}</dd>
    </div>
  );
}
