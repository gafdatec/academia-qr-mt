'use client';

import type { StudentSummaryDto } from '@alq/shared';
import { ChevronRight, QrCode } from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';
import { NextClassLine } from '@/components/catalog/next-class-line';
import { GettingStarted } from '@/components/onboarding/getting-started';
import { PersonAvatar } from '@/components/people/person-avatar';
import { InstallAppCard } from '@/components/pwa/install-app-card';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useSession } from '@/lib/auth/session-context';
import { useStudentAccount } from '@/lib/billing/billing-api';
import { ACCOUNT_STATUS_LABELS, ACCOUNT_STATUS_TONES } from '@/lib/billing/labels';
import { useStudentSchedule } from '@/lib/catalog/enrollments-api';
import { scheduleSummary } from '@/lib/catalog/labels';
import { fullName, STUDENT_STATUS_LABELS, STUDENT_STATUS_TONES } from '@/lib/people/labels';
import { useKeepQrsOnDevice, useMyStudents } from '@/lib/portal/portal-api';
import { childHref, childQrHref } from '@/lib/portal/routes';
import { ChildRecord } from './alumno/child-record';

/**
 * Home of the family portal (F9). A guardian with several children picks one; with a single
 * student (one child, or the student's own account) the record opens right here.
 */
export function PortalHome() {
  const me = useSession();
  const students = useMyStudents();
  const items = students.data?.items;
  const owners = useMemo(
    () => items?.map((s) => ({ id: s.id, firstName: s.firstName, lastName: s.lastName })),
    [items],
  );
  useKeepQrsOnDevice(me.id, owners);
  const isGuardian = me.role === 'GUARDIAN';

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">
          Hola, {me.firstName}
        </h1>
        <p className="max-w-prose text-muted">
          {isGuardian
            ? 'Aquí ves el código QR, el horario, las asistencias y los pagos de tus hijos.'
            : 'Aquí ves tu código QR, tu horario y tus asistencias.'}
        </p>
      </div>
      {/* F25: the family's first steps (QR, portal, profile); hidden once the user closes it. */}
      <GettingStarted />
      {/* F38: families keep the QR on the phone: invite them to install ("Ahora no" for 30 days). */}
      <InstallAppCard dismissible />
      {students.isPending ? (
        <Spinner label="Cargando" />
      ) : students.isError ? (
        <Alert tone="error">
          <p>{errorMessage(students.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => students.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : students.data.items.length === 0 ? (
        <Alert tone="info">
          <p>
            {isGuardian
              ? 'Tu cuenta todavía no tiene alumnos vinculados.'
              : 'Tu cuenta todavía no está vinculada a tu ficha de alumno.'}{' '}
            Comunícate con la academia para que lo revisen.
          </p>
        </Alert>
      ) : students.data.items.length === 1 && students.data.items[0] ? (
        <ChildRecord studentId={students.data.items[0].id} embedded />
      ) : (
        // F19: on PC the children's cards side by side (2 columns from 1280 px, 3 from 1536 px).
        <ul
          data-tour="portal-children"
          className="grid gap-3 xl:grid-cols-2 xl:gap-4 2xl:grid-cols-3"
        >
          {students.data.items.map((student) => (
            <ChildCard key={student.id} student={student} showAccount={isGuardian} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ChildCard({ student, showAccount }: { student: StudentSummaryDto; showAccount: boolean }) {
  const name = fullName(student);
  const schedule = useStudentSchedule(student.id);
  // The API answers 403 to the STUDENT role: only guardians ask for the account.
  const account = useStudentAccount(showAccount ? student.id : null);
  const slots = schedule.data?.items
    .filter((item) => item.status === 'ACTIVE')
    .flatMap((item) => item.schedules);
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex items-start gap-3">
        <PersonAvatar person={student} className="size-12 text-base" />
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="text-lg font-bold break-words text-heading">{name}</h2>
          <p className="text-sm text-muted">
            {student.site.name}
            {slots
              ? ` · ${slots.length > 0 ? scheduleSummary(slots) : 'Sin clases asignadas'}`
              : ''}
          </p>
          <p className="flex flex-wrap gap-2">
            {student.status !== 'ACTIVE' ? (
              <Badge tone={STUDENT_STATUS_TONES[student.status]}>
                {STUDENT_STATUS_LABELS[student.status]}
              </Badge>
            ) : null}
            {account.data ? (
              <Badge tone={ACCOUNT_STATUS_TONES[account.data.status]}>
                Pagos: {ACCOUNT_STATUS_LABELS[account.data.status].toLocaleLowerCase('es-PE')}
              </Badge>
            ) : null}
          </p>
        </div>
      </div>
      <NextClassLine studentId={student.id} />
      <div className="mt-auto flex flex-wrap gap-2">
        <Button asChild size="sm">
          <Link href={childQrHref(student.id)}>
            <QrCode aria-hidden="true" />
            Ver QR
          </Link>
        </Button>
        <Button asChild size="sm" variant="secondary">
          <Link
            href={childHref(student.id)}
            aria-label={`Ver horario, asistencias y pagos de ${name}`}
          >
            Horario, asistencias y pagos
            <ChevronRight aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </li>
  );
}
