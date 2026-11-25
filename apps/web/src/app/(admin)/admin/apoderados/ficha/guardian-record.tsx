'use client';

import { can, type GuardianDto } from '@alq/shared';
import { ArrowLeft, Mail, Pencil, Phone, RotateCcw, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { AccountPanel } from '@/components/people/account-panel';
import { RecordNotFound } from '@/components/people/record-not-found';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage, isApiError } from '@/lib/api/errors';
import { useSession } from '@/lib/auth/session-context';
import { formatDateTime } from '@/lib/format';
import { useListHref } from '@/lib/layout/list-params';
import { useDeleteGuardian, useGuardian, useRestoreGuardian } from '@/lib/people/guardians-api';
import {
  DOCUMENT_TYPE_LABELS,
  fullName,
  RELATIONSHIP_LABELS,
  STUDENT_STATUS_LABELS,
  STUDENT_STATUS_TONES,
} from '@/lib/people/labels';
import { GUARDIANS_HREF, readRecordId, studentRecordHref } from '@/lib/people/record-links';
import { GuardianConsents } from './guardian-consents';
import { GuardianEditDialog } from './guardian-edit-dialog';

/** `/admin/apoderados/ficha?id=…` (static page; the id is validated before any request). */
export function GuardianRecordPage() {
  const id = readRecordId(useSearchParams());
  const record = useGuardian(id);
  if (id === null || (record.isError && isApiError(record.error) && record.error.status === 404)) {
    return (
      <RecordNotFound backHref={GUARDIANS_HREF}>
        No encontramos a este apoderado. Puede que haya sido eliminado o que sus hijos no estén en
        tus locales.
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
  return <GuardianRecord guardian={record.data} />;
}

function GuardianRecord({ guardian }: { guardian: GuardianDto }) {
  const me = useSession();
  const router = useRouter();
  // F19: back to the list with the page and filters it was left on
  const backHref = useListHref(GUARDIANS_HREF);
  const deleted = guardian.deletedAt !== null;
  const canWrite = can(me.role, 'guardians', 'manage') && !deleted;
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<GuardianDto | null>(null);
  const [confirm, setConfirm] = useState<'delete' | 'restore' | null>(null);
  const remove = useDeleteGuardian();
  const restore = useRestoreGuardian();
  const current = confirm === 'restore' ? restore : remove;
  const name = fullName(guardian);
  const hasChildren = guardian.children.length > 0;
  const done = (message: string) => {
    setEditing(null);
    setNotice(message);
  };

  const onConfirm = () => {
    if (confirm === 'restore') {
      restore.mutate(guardian.id, {
        onSuccess: () => {
          setConfirm(null);
          done(`Se restauró a ${name}. Su cuenta del portal sigue desactivada.`);
        },
      });
    } else {
      remove.mutate(guardian.id, { onSuccess: () => router.push(backHref) });
    }
  };

  return (
    <div className="space-y-5">
      <Link
        href={backHref}
        className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Apoderados
      </Link>
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {deleted && guardian.deletedAt ? (
        <Alert tone="error">
          <p>Este apoderado fue eliminado el {formatDateTime(guardian.deletedAt)}.</p>
        </Alert>
      ) : null}

      <section
        data-tour="record-header"
        className="space-y-3 rounded-xl border border-line bg-surface p-5 xl:p-4"
      >
        <h1 className="text-2xl font-bold tracking-tight break-words text-heading">{name}</h1>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 xl:grid-cols-4">
          <div>
            <dt className="font-semibold text-ink">
              {DOCUMENT_TYPE_LABELS[guardian.documentType]}
            </dt>
            <dd className="text-muted">{guardian.documentNumber}</dd>
          </div>
          <div>
            <dt className="font-semibold text-ink">Celular</dt>
            <dd>
              <a
                href={`tel:${guardian.phone}`}
                className="inline-flex min-h-6 items-center gap-1 text-accent pointer-coarse:min-h-11"
              >
                <Phone aria-hidden="true" className="size-3.5" />
                {guardian.phone}
              </a>
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-ink">Correo</dt>
            <dd>
              <a
                href={`mailto:${guardian.email}`}
                className="inline-flex min-h-6 items-center gap-1 break-all text-accent pointer-coarse:min-h-11"
              >
                <Mail aria-hidden="true" className="size-3.5" />
                {guardian.email}
              </a>
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-ink">Avisos por correo</dt>
            <dd className="text-muted">{guardian.notifyByEmail ? 'Sí' : 'No'}</dd>
          </div>
          {guardian.address ? (
            <div className="sm:col-span-2">
              <dt className="font-semibold text-ink">Dirección</dt>
              <dd className="text-muted">{guardian.address}</dd>
            </div>
          ) : null}
        </dl>
        <div data-tour="record-actions" className="flex flex-wrap gap-2">
          {canWrite ? (
            <>
              <Button variant="secondary" size="sm" onClick={() => setEditing(guardian)}>
                <Pencil aria-hidden="true" />
                Editar
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={hasChildren}
                title={hasChildren ? 'Primero quítalo de las fichas de sus hijos' : undefined}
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

      <div className="grid items-start gap-5 lg:grid-cols-3">
        <section
          data-tour="guardian-children"
          aria-labelledby="guardian-children"
          className="space-y-2 rounded-xl border border-line bg-surface p-5 xl:p-4"
        >
          <h2 id="guardian-children" className="text-lg font-bold text-heading">
            Hijos
          </h2>
          {hasChildren ? (
            <ul className="divide-y divide-line">
              {guardian.children.map((child) => (
                <li key={child.studentId} className="space-y-1 py-2">
                  <Link
                    href={studentRecordHref(child.studentId)}
                    className="font-semibold text-heading underline-offset-4 hover:underline"
                  >
                    {fullName(child)}
                  </Link>
                  <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
                    {RELATIONSHIP_LABELS[child.relationship]}
                    {child.isPrimary ? <Badge>Principal</Badge> : null}
                    <Badge tone={STUDENT_STATUS_TONES[child.status]}>
                      {STUDENT_STATUS_LABELS[child.status]}
                    </Badge>
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No tiene alumnos vinculados en tus locales.</p>
          )}
        </section>
        <div className="rounded-xl border border-line bg-surface p-5 xl:p-4">
          <GuardianConsents guardian={guardian} canWrite={canWrite} onDone={done} />
        </div>
        <div className="rounded-xl border border-line bg-surface p-5 xl:p-4">
          <AccountPanel
            owner="guardian"
            ownerId={guardian.id}
            name={name}
            account={guardian.account}
            canWrite={canWrite}
            blockedReason={
              guardian.dataConsentAt
                ? null
                : 'Primero registra su autorización de tratamiento de datos.'
            }
            onDone={done}
          />
        </div>
      </div>

      {canWrite ? (
        <GuardianEditDialog guardian={editing} onClose={() => setEditing(null)} onSaved={done} />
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
        title={confirm === 'restore' ? 'Restaurar apoderado' : 'Eliminar apoderado'}
        confirmLabel={confirm === 'restore' ? 'Restaurar' : 'Eliminar'}
        danger={confirm !== 'restore'}
        pending={current.isPending}
        error={current.error}
        onConfirm={onConfirm}
      >
        {confirm === 'restore' ? (
          <p>Los datos de {name} volverán a estar disponibles. Su cuenta seguirá desactivada.</p>
        ) : (
          <p>
            Se eliminarán los datos de {name} y su cuenta del portal se desactivará. Solo es posible
            cuando ya no tiene alumnos vinculados.
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}
