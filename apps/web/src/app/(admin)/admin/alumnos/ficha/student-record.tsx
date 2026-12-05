'use client';

import { can, limaToday, type StudentDto } from '@alq/shared';
import { ArrowLeft, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { StudentCalendar } from '@/components/attendance/student-calendar';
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
import { useScreenWidth } from '@/lib/layout/media-query';
import {
  ageOn,
  DOCUMENT_TYPE_LABELS,
  formatAge,
  formatCalendarDate,
  fullName,
} from '@/lib/people/labels';
import { readRecordId, STUDENTS_HREF } from '@/lib/people/record-links';
import { useDeleteStudent, useRestoreStudent, useStudent } from '@/lib/people/students-api';
import { useActiveSite } from '@/lib/site/site-context';
import { cn } from '@/lib/utils';
import { StudentStatusBadges } from '../student-row';
import { StudentAttendance } from './student-attendance';
import { StudentBilling } from './student-billing';
import { StudentEditDialog } from './student-edit-dialog';
import { StudentEnrollments } from './student-enrollments';
import { StudentGuardians } from './student-guardians';
import { StudentPhoto } from './student-photo';
import { StudentQr } from './student-qr';
import { StudentSections } from './student-sections';
import { StudentUniform } from './student-uniform';

/** `/admin/alumnos/ficha?id=…` (static page; the id is validated before any request). */
export function StudentRecordPage() {
  const id = readRecordId(useSearchParams());
  const record = useStudent(id);
  if (id === null || (record.isError && isApiError(record.error) && record.error.status === 404)) {
    return (
      <RecordNotFound backHref={STUDENTS_HREF}>
        No encontramos a este alumno. Puede que haya sido eliminado o que pertenezca a un local que
        no tienes a cargo.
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
  return <StudentRecord student={record.data} />;
}

function StudentRecord({ student }: { student: StudentDto }) {
  const me = useSession();
  const { sites } = useActiveSite();
  const router = useRouter();
  // F19: back to the list with the page and filters it was left on
  const backHref = useListHref(STUDENTS_HREF);
  const deleted = student.deletedAt !== null;
  const canWrite = can(me.role, 'students', 'write') && !deleted;
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<StudentDto | null>(null);
  const [confirm, setConfirm] = useState<'delete' | 'restore' | null>(null);
  const remove = useDeleteStudent();
  const restore = useRestoreStudent();
  const current = confirm === 'restore' ? restore : remove;
  const name = fullName(student);
  const width = useScreenWidth();
  const done = (message: string) => {
    setEditing(null);
    setNotice(message);
  };

  const onConfirm = () => {
    if (confirm === 'restore') {
      restore.mutate(student.id, {
        onSuccess: () => {
          setConfirm(null);
          done(`Se restauró a ${name}. Su cuenta del portal sigue desactivada.`);
        },
      });
    } else {
      remove.mutate(student.id, { onSuccess: () => router.push(backHref) });
    }
  };

  return (
    <div className="space-y-5">
      <Link
        href={backHref}
        className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Alumnos
      </Link>
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {deleted && student.deletedAt ? (
        <Alert tone="error">
          <p>Este alumno fue eliminado el {formatDateTime(student.deletedAt)}.</p>
        </Alert>
      ) : null}

      <section
        data-tour="record-header"
        aria-label="Datos del alumno"
        className="space-y-4 rounded-xl border border-line bg-surface p-5 xl:p-4"
      >
        <div className="flex flex-col gap-5 sm:flex-row xl:items-start xl:gap-6">
          <StudentPhoto student={student} canWrite={canWrite} onDone={done} />
          <div className="min-w-0 flex-1 space-y-3">
            <div className="space-y-2">
              <h1 className="text-2xl font-bold tracking-tight break-words text-heading">{name}</h1>
              <p className="flex flex-wrap items-center gap-2">
                <StudentStatusBadges student={student} />
                <Badge tone="neutral" title={student.site.name}>
                  {student.site.code} · {student.site.name}
                </Badge>
              </p>
            </div>
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 xl:grid-cols-4">
              <Item label={DOCUMENT_TYPE_LABELS[student.documentType]}>
                {student.documentNumber}
              </Item>
              <Item label="Nacimiento">
                {formatCalendarDate(student.birthDate)} (
                {formatAge(ageOn(student.birthDate, limaToday()))})
              </Item>
              <Item label="Inscripción">{formatCalendarDate(student.enrollmentDate)}</Item>
              {student.notes ? (
                <div className="sm:col-span-2 xl:col-span-4">
                  <dt className="font-semibold text-ink">Observaciones</dt>
                  <dd className="whitespace-pre-line text-muted">{student.notes}</dd>
                </div>
              ) : null}
            </dl>
            <div className="flex flex-wrap gap-2">
              {canWrite ? (
                <>
                  <Button variant="secondary" size="sm" onClick={() => setEditing(student)}>
                    <Pencil aria-hidden="true" />
                    Editar
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirm('delete')}>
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
          </div>
        </div>
        <div className="grid gap-3 border-t border-line pt-4 md:grid-cols-2 xl:grid-cols-[minmax(0,5fr)_minmax(0,3fr)_minmax(0,3fr)]">
          <MiniCard className="md:col-span-2 xl:col-span-1">
            <StudentGuardians student={student} canWrite={canWrite} onDone={done} />
          </MiniCard>
          <MiniCard>
            <AccountPanel
              compact
              owner="student"
              ownerId={student.id}
              name={name}
              account={student.account}
              canWrite={canWrite}
              blockedReason={
                student.status === 'ACTIVE' ? null : 'Solo los alumnos activos pueden tener cuenta.'
              }
              onDone={done}
            />
          </MiniCard>
          {deleted ? null : (
            <MiniCard>
              <StudentQr student={student} onDone={done} />
            </MiniCard>
          )}
        </div>
      </section>

      <StudentSections
        width={width}
        enrollments={
          <StudentEnrollments
            student={student}
            canWrite={can(me.role, 'groups', 'write') && !deleted}
            onDone={done}
          />
        }
        billing={can(me.role, 'billing', 'read') ? <StudentBilling student={student} /> : null}
        uniform={
          can(me.role, 'billing', 'read') ? (
            <div data-tour="student-extras">
              <StudentUniform student={student} canWrite={canWrite} onDone={done} />
            </div>
          ) : null
        }
        attendance={<StudentAttendance student={student} onDone={done} />}
        calendar={<StudentCalendar studentId={student.id} />}
      />

      {canWrite ? (
        <StudentEditDialog
          student={editing}
          sites={sites}
          onClose={() => setEditing(null)}
          onSaved={done}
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
        title={confirm === 'restore' ? 'Restaurar alumno' : 'Eliminar alumno'}
        confirmLabel={confirm === 'restore' ? 'Restaurar' : 'Eliminar'}
        danger={confirm !== 'restore'}
        pending={current.isPending}
        error={current.error}
        onConfirm={onConfirm}
      >
        {confirm === 'restore' ? (
          <p>{name} volverá a la lista de su local. Su cuenta del portal seguirá desactivada.</p>
        ) : (
          <p>
            {name} saldrá de las listas y su cuenta del portal se desactivará. Si solo dejó de
            entrenar, mejor cámbiale el estado a <strong>Retirado</strong>.
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}

function MiniCard({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn('min-w-0 rounded-lg border border-line p-3', className)}>{children}</div>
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
