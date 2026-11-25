'use client';

import type { StudentDto } from '@alq/shared';
import { ArrowLeft, QrCode } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { NextClassLine } from '@/components/catalog/next-class-line';
import { PersonAvatar } from '@/components/people/person-avatar';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage, isApiError } from '@/lib/api/errors';
import { useSession } from '@/lib/auth/session-context';
import { useScreenWidth } from '@/lib/layout/media-query';
import { fullName, STUDENT_STATUS_LABELS, STUDENT_STATUS_TONES } from '@/lib/people/labels';
import { isSafePhotoUrl } from '@/lib/people/photo';
import { readRecordId } from '@/lib/people/record-links';
import { useStudent, useStudentPhotoUrl } from '@/lib/people/students-api';
import { childQrHref, PORTAL_HREF } from '@/lib/portal/routes';
import { ChildAttendance } from './child-attendance';
import { ChildBilling } from './child-billing';
import { ChildCredits } from './child-credits';
import { ChildSchedule } from './child-schedule';
import { ChildSections } from './child-sections';
import { ChildUniform } from './child-uniform';

/** `/portal/alumno?id=…` (static page; the id is validated before any request). */
export function ChildRecordPage() {
  const id = readRecordId(useSearchParams());
  if (id === null) return <ChildNotFound />;
  return <ChildRecord studentId={id} />;
}

function ChildNotFound() {
  return (
    <div className="mx-auto max-w-lg space-y-4 rounded-xl border border-line bg-surface p-8 text-center">
      <p className="text-muted">
        No encontramos a este alumno en tu cuenta. Si crees que es un error, comunícate con la
        academia.
      </p>
      <Button asChild variant="secondary">
        <Link href={PORTAL_HREF}>Volver al inicio</Link>
      </Button>
    </div>
  );
}

/**
 * Everything a family sees of one student: QR, schedule, attendance, payments (guardians only:
 * the API hides money from the STUDENT role) and makeup classes. Read-only.
 * `embedded` = shown on the home page (single student): no back link.
 */
export function ChildRecord({
  studentId,
  embedded = false,
}: {
  studentId: string;
  embedded?: boolean;
}) {
  const me = useSession();
  const width = useScreenWidth();
  const record = useStudent(studentId);
  if (record.isError && isApiError(record.error) && record.error.status === 404) {
    return <ChildNotFound />;
  }
  if (record.isPending) {
    return (
      <div className="flex justify-center py-16 text-heading">
        <Spinner className="size-8" label="Cargando" />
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
  const student = record.data;
  const isGuardian = me.role === 'GUARDIAN';
  return (
    <div className="space-y-6">
      {embedded ? null : (
        <Link
          href={PORTAL_HREF}
          className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent underline-offset-2 hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Inicio
        </Link>
      )}
      <ChildSections
        width={width}
        header={<ChildHeader student={student} embedded={embedded} />}
        notices={
          student.status === 'ACTIVE' ? (
            <NextClassLine studentId={student.id} />
          ) : (
            <Alert tone="info">
              <p>
                {student.status === 'SUSPENDED'
                  ? 'El alumno está suspendido: por ahora no se registra su asistencia.'
                  : 'El alumno está retirado de la academia. Aquí queda su historial.'}
              </p>
            </Alert>
          )
        }
        schedule={
          <Panel tour="portal-schedule">
            <ChildSchedule studentId={student.id} showFees={isGuardian} />
          </Panel>
        }
        attendance={
          <Panel tour="portal-attendance">
            <ChildAttendance studentId={student.id} enrollmentDate={student.enrollmentDate} />
          </Panel>
        }
        billing={
          isGuardian ? (
            <Panel tour="portal-billing">
              <ChildBilling studentId={student.id} />
            </Panel>
          ) : null
        }
        credits={
          <Panel>
            <ChildCredits studentId={student.id} />
          </Panel>
        }
        uniform={<ChildUniformPanel studentId={student.id} />}
      />
    </div>
  );
}

/** The uniform panel only exists when there is something to say (F15). */
function ChildUniformPanel({ studentId }: { studentId: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-4 empty:hidden sm:p-5">
      <ChildUniform studentId={studentId} />
    </div>
  );
}

/** `tour`: anchor of the portal guide (F25). */
function Panel({ children, tour }: { children: React.ReactNode; tour?: string }) {
  return (
    <div data-tour={tour} className="rounded-xl border border-line bg-surface p-4 sm:p-5">
      {children}
    </div>
  );
}

function ChildHeader({ student, embedded }: { student: StudentDto; embedded: boolean }) {
  const photo = useStudentPhotoUrl(student.id, student.hasPhoto);
  const name = fullName(student);
  const url =
    photo.data && isSafePhotoUrl(photo.data.url, window.location.origin) ? photo.data.url : null;
  const Title = embedded ? 'h2' : 'h1';
  return (
    <div
      data-tour="portal-child-header"
      className="flex flex-wrap items-center gap-4 rounded-xl border border-line bg-surface p-4 sm:p-5"
    >
      <div className="size-20 shrink-0 overflow-hidden rounded-2xl bg-accent-soft">
        {url ? (
          // biome-ignore lint/performance/noImgElement: signed private URL, next/image would proxy and cache it
          <img
            src={url}
            alt={`Foto de ${name}`}
            referrerPolicy="no-referrer"
            className="size-full object-cover"
            onError={() => {
              // an expired signed URL gets a new one; any other failure keeps the initials
              if (photo.data && Date.parse(photo.data.expiresAt) <= Date.now()) photo.refetch();
            }}
          />
        ) : (
          <PersonAvatar person={student} className="size-full rounded-none text-2xl" />
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <Title className="text-xl font-bold break-words text-heading sm:text-2xl">{name}</Title>
        <p className="text-sm text-muted">{student.site.name}</p>
        {student.status !== 'ACTIVE' ? (
          <Badge tone={STUDENT_STATUS_TONES[student.status]}>
            {STUDENT_STATUS_LABELS[student.status]}
          </Badge>
        ) : null}
      </div>
      <Button asChild className="w-full sm:w-auto">
        <Link href={childQrHref(student.id)}>
          <QrCode aria-hidden="true" />
          Mostrar código QR
        </Link>
      </Button>
    </div>
  );
}
