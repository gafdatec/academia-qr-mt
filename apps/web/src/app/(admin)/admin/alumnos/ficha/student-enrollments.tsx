'use client';

import type { EnrollmentDto, GroupScheduleDto, StudentDto } from '@alq/shared';
import { centsToMoney, limaToday } from '@alq/shared';
import { CalendarClock, ClipboardPlus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import {
  type EnrollmentAction,
  EnrollmentActionDialogs,
  EnrollmentMenu,
} from '@/components/catalog/enrollment-actions';
import { EnrollmentLeaves } from '@/components/catalog/enrollment-leaves';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useEnrollments, useStudentSchedule } from '@/lib/catalog/enrollments-api';
import {
  discountLabel,
  ENROLLMENT_STATUS_LABELS,
  ENROLLMENT_STATUS_TONES,
  netCents,
  paymentDayLabel,
  scheduleSummary,
} from '@/lib/catalog/labels';
import { leaveBadge } from '@/lib/catalog/leave-form';
import { groupRecordHref } from '@/lib/catalog/links';
import { formatMoney } from '@/lib/format';
import { formatCalendarDate } from '@/lib/people/labels';
import { EnrollDialog } from './enroll-dialog';

/** Groups (weekly schedule) and fees of a student: B7 enrollments with the B10 billing rule. */
export function StudentEnrollments({
  student,
  canWrite,
  onDone,
}: {
  student: StudentDto;
  canWrite: boolean;
  onDone: (message: string) => void;
}) {
  const [showEnded, setShowEnded] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [action, setAction] = useState<EnrollmentAction | null>(null);
  const list = useEnrollments({ studentId: student.id, status: showEnded ? 'ALL' : 'OPEN' });
  const schedule = useStudentSchedule(student.id);
  const slotsOf = new Map<string, GroupScheduleDto[]>(
    (schedule.data?.items ?? []).map((item) => [item.enrollmentId, item.schedules]),
  );
  const active = student.status === 'ACTIVE';
  const done = (message: string) => {
    setAction(null);
    setEnrolling(false);
    onDone(message);
  };

  return (
    <section
      data-tour="student-enrollments"
      aria-labelledby="student-enrollments"
      className="space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="student-enrollments" className="text-lg font-bold text-heading">
          Grupos y cuotas
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Checkbox
            label="Ver finalizadas"
            checked={showEnded}
            onChange={(event) => setShowEnded(event.target.checked)}
          />
          {canWrite ? (
            <Button
              variant="secondary"
              size="sm"
              disabled={!active}
              title={active ? undefined : 'Solo los alumnos activos se pueden matricular'}
              onClick={() => setEnrolling(true)}
            >
              <ClipboardPlus aria-hidden="true" />
              Matricular
            </Button>
          ) : null}
        </div>
      </div>
      {list.isPending ? (
        <div className="flex justify-center py-6 text-heading">
          <Spinner className="size-6" label="Cargando matrículas" />
        </div>
      ) : list.isError ? (
        <Alert tone="error">
          <p>{errorMessage(list.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => list.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : list.data.items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">
          {showEnded
            ? 'No tiene matrículas.'
            : 'No está matriculado en ningún grupo: sin grupo no tiene horario ni se le toma asistencia.'}
        </p>
      ) : (
        <ul className="space-y-3">
          {list.data.items.map((e) => (
            <li key={e.id}>
              <EnrollmentCard
                enrollment={e}
                slots={slotsOf.get(e.id) ?? null}
                canWrite={canWrite}
                onAction={setAction}
                onDone={onDone}
              />
            </li>
          ))}
        </ul>
      )}
      {canWrite ? (
        <>
          <EnrollDialog
            student={student}
            open={enrolling}
            onClose={() => setEnrolling(false)}
            onDone={done}
          />
          <EnrollmentActionDialogs action={action} onClose={() => setAction(null)} onDone={done} />
        </>
      ) : null}
    </section>
  );
}

function EnrollmentCard({
  enrollment: e,
  slots,
  canWrite,
  onAction,
  onDone,
}: {
  enrollment: EnrollmentDto;
  /** Weekly slots (open enrollments only; null for ended ones). */
  slots: GroupScheduleDto[] | null;
  canWrite: boolean;
  onAction: (action: EnrollmentAction) => void;
  onDone: (message: string) => void;
}) {
  const discount = discountLabel(e, formatMoney);
  const onLeave = leaveBadge(e.leave, limaToday());
  const monthly = e.feePlan && e.feePlan.billingMode === 'ENROLLMENT_CYCLE';
  return (
    <div className="flex gap-3 rounded-lg border border-line p-4">
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="flex flex-wrap items-center gap-2">
          <Link
            href={groupRecordHref(e.group.id)}
            className="font-semibold break-words text-heading underline-offset-4 hover:underline"
          >
            {e.group.name}
          </Link>
          <Badge tone={ENROLLMENT_STATUS_TONES[e.status]}>
            {ENROLLMENT_STATUS_LABELS[e.status]}
          </Badge>
          {onLeave ? <Badge tone="warning">{onLeave}</Badge> : null}
          {e.outOfCategory ? <Badge tone="warning">Fuera de categoría</Badge> : null}
          {e.status !== 'ENDED' && e.group.status !== 'ACTIVE' ? (
            <Badge tone="muted">Grupo inactivo</Badge>
          ) : null}
        </p>
        {slots ? (
          <p className="flex items-start gap-1.5 text-sm text-ink">
            <CalendarClock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent" />
            <span>{scheduleSummary(slots)}</span>
          </p>
        ) : null}
        <p className="text-sm text-muted">
          Desde {formatCalendarDate(e.startDate)}
          {e.endDate ? ` hasta ${formatCalendarDate(e.endDate)}` : ''}
        </p>
        {e.feePlan ? (
          <p className="text-sm text-ink">
            {e.feePlan.name}: {formatMoney(e.feePlan.amount)}
            {discount ? (
              <>
                {' '}
                − {discount} ={' '}
                <strong>{formatMoney(centsToMoney(netCents(e.feePlan.amount, e)))}</strong>
                {e.discountReason ? ` (${e.discountReason})` : ''}
              </>
            ) : null}
          </p>
        ) : (
          <p className="text-sm text-muted">Sin plan de cuota: no se le emiten cuotas.</p>
        )}
        {monthly && e.status !== 'ENDED' ? (
          <p className="text-sm text-muted">
            Paga el {paymentDayLabel(e.billingAnchorDate)}
            {e.nextPeriodStart
              ? ` · próxima cuota por emitir: ${formatCalendarDate(e.nextPeriodStart)}`
              : ''}
          </p>
        ) : null}
        {e.status !== 'ENDED' ? (
          <EnrollmentLeaves enrollment={e} canWrite={canWrite} onDone={onDone} />
        ) : null}
      </div>
      {canWrite ? (
        <EnrollmentMenu
          enrollment={e}
          label={`Acciones para la matrícula en ${e.group.name}`}
          onAction={onAction}
        />
      ) : null}
    </div>
  );
}
