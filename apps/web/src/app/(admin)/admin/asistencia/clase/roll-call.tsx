'use client';

import {
  type AttendanceSessionDto,
  type AttendanceSessionStudentDto,
  addDaysIso,
  can,
  limaToday,
} from '@alq/shared';
import { ArrowLeft, ChevronLeft, ChevronRight, Pencil, Plus } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { CorrectionDialog, type CorrectionTarget } from '@/components/attendance/correction-dialog';
import {
  ManualAttendanceDialog,
  type ManualAttendanceTarget,
} from '@/components/attendance/manual-attendance-dialog';
import { RecordNotFound } from '@/components/people/record-not-found';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage, isApiError } from '@/lib/api/errors';
import { useAttendanceSession } from '@/lib/attendance/attendance-api';
import { oldestManualDate } from '@/lib/attendance/attendance-form';
import {
  ATTENDANCE_HREF,
  ATTENDANCE_METHOD_LABELS,
  ATTENDANCE_STATUS_LABELS,
  ATTENDANCE_STATUS_TONES,
  formatLimaTime,
  rollCallHref,
} from '@/lib/attendance/labels';
import { readRollCallParams } from '@/lib/attendance/roll-call-params';
import { useSession } from '@/lib/auth/session-context';
import { WEEKDAY_LABELS } from '@/lib/catalog/labels';
import { groupRecordHref } from '@/lib/catalog/links';
import { formatLongDate } from '@/lib/format';
import { fullName } from '@/lib/people/labels';
import { studentRecordHref } from '@/lib/people/record-links';

const SUMMARY_ORDER = ['PRESENT', 'LATE', 'EXCUSED', 'ABSENT', 'PENDING'] as const;
const SUMMARY_LABELS = { ...ATTENDANCE_STATUS_LABELS, PENDING: 'Sin registro' } as const;

/** `/admin/asistencia/clase?grupo=&fecha=` (B8 `GET /attendance/session`, no `x-site-id`). */
export function RollCallPage() {
  const today = limaToday();
  const { groupId, date } = readRollCallParams(useSearchParams(), today);
  const session = useAttendanceSession(groupId, date);
  if (groupId === null || (isApiError(session.error) && session.error.status === 404)) {
    return (
      <RecordNotFound backHref={ATTENDANCE_HREF}>
        No encontramos este grupo. Puede que haya sido eliminado o que pertenezca a un local que no
        tienes a cargo.
      </RecordNotFound>
    );
  }
  if (session.isPending) {
    return (
      <div className="flex justify-center py-16 text-heading">
        <Spinner className="size-8" label="Cargando lista" />
      </div>
    );
  }
  if (session.isError) {
    return (
      <Alert tone="error">
        <p>{errorMessage(session.error)}</p>
        <Button variant="secondary" size="sm" onClick={() => session.refetch()}>
          Reintentar
        </Button>
      </Alert>
    );
  }
  return <RollCall session={session.data} today={today} />;
}

function RollCall({ session, today }: { session: AttendanceSessionDto; today: string }) {
  const me = useSession();
  const canWrite = can(me.role, 'attendance', 'write');
  const [manual, setManual] = useState<ManualAttendanceTarget | null>(null);
  const [correcting, setCorrecting] = useState<CorrectionTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { group, date } = session;
  // The API takes manual records from today − 60 to today.
  const canRecord = canWrite && date <= today && date >= oldestManualDate(today);
  const done = (message: string) => {
    setManual(null);
    setCorrecting(null);
    setNotice(message);
  };

  return (
    <div className="space-y-5">
      <Link
        href={ATTENDANCE_HREF}
        className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Asistencias
      </Link>
      <header className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight break-words text-heading">
          <Link href={groupRecordHref(group.id)} className="underline-offset-2 hover:underline">
            {group.name}
          </Link>
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href={rollCallHref(group.id, addDaysIso(date, -1))} aria-label="Día anterior">
              <ChevronLeft aria-hidden="true" />
            </Link>
          </Button>
          <p className="font-semibold text-ink first-letter:uppercase">{formatLongDate(date)}</p>
          {date < today ? (
            <Button asChild variant="ghost" size="sm">
              <Link href={rollCallHref(group.id, addDaysIso(date, 1))} aria-label="Día siguiente">
                <ChevronRight aria-hidden="true" />
              </Link>
            </Button>
          ) : null}
        </div>
        <p className="text-sm text-muted">
          {session.schedules.length > 0
            ? `Clase: ${session.schedules.map((s) => `${s.startTime}–${s.endTime}`).join(', ')}`
            : `Este grupo no tiene clase los ${WEEKDAY_LABELS[session.weekday].toLowerCase()}.`}
        </p>
      </header>

      <ul className="flex flex-wrap gap-2" aria-label="Resumen">
        {SUMMARY_ORDER.map((key) => (
          <li key={key}>
            <Badge tone={key === 'PENDING' ? 'muted' : ATTENDANCE_STATUS_TONES[key]}>
              {SUMMARY_LABELS[key]}: {session.summary[key]}
            </Badge>
          </li>
        ))}
      </ul>

      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {session.students.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-8 text-center text-muted">
          No hay alumnos matriculados en este grupo para ese día.
        </p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {session.students.map((entry) => (
            <li key={entry.student.id}>
              <RollCallRow
                entry={entry}
                canRecord={canRecord}
                canWrite={canWrite}
                onRecord={() =>
                  setManual({
                    student: entry.student,
                    group: { id: group.id, name: group.name },
                    date,
                  })
                }
                onCorrect={(attendance) =>
                  setCorrecting({
                    id: attendance.id,
                    status: attendance.status,
                    studentName: fullName(entry.student),
                    groupName: group.name,
                    sessionDate: date,
                  })
                }
              />
            </li>
          ))}
        </ul>
      )}

      {canWrite ? (
        <>
          <ManualAttendanceDialog target={manual} onClose={() => setManual(null)} onDone={done} />
          <CorrectionDialog target={correcting} onClose={() => setCorrecting(null)} onDone={done} />
        </>
      ) : null}
    </div>
  );
}

function RollCallRow({
  entry,
  canRecord,
  canWrite,
  onRecord,
  onCorrect,
}: {
  entry: AttendanceSessionStudentDto;
  canRecord: boolean;
  canWrite: boolean;
  onRecord: () => void;
  onCorrect: (attendance: NonNullable<AttendanceSessionStudentDto['attendance']>) => void;
}) {
  const { student, attendance, enrollmentStatus, onLeave } = entry;
  const name = fullName(student);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0 space-y-1">
        <Link
          href={studentRecordHref(student.id)}
          className="font-semibold break-words text-heading underline-offset-2 hover:underline"
        >
          {name}
        </Link>
        <p className="flex flex-wrap gap-2 text-sm text-muted">
          {enrollmentStatus === 'PAUSED' ? <Badge tone="muted">Matrícula pausada</Badge> : null}
          {onLeave ? <Badge tone="warning">En descanso</Badge> : null}
          {enrollmentStatus === null ? <Badge tone="neutral">Recuperación</Badge> : null}
          {attendance ? (
            <span>
              {ATTENDANCE_METHOD_LABELS[attendance.method]} ·{' '}
              {formatLimaTime(attendance.checkedInAt)}
            </span>
          ) : null}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {attendance ? (
          <>
            <Badge tone={ATTENDANCE_STATUS_TONES[attendance.status]}>
              {ATTENDANCE_STATUS_LABELS[attendance.status]}
            </Badge>
            {canWrite ? (
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Corregir la asistencia de ${name}`}
                onClick={() => onCorrect(attendance)}
              >
                <Pencil aria-hidden="true" />
                Corregir
              </Button>
            ) : null}
          </>
        ) : (
          <>
            <Badge tone="muted">{onLeave ? 'No se espera' : 'Sin registro'}</Badge>
            {canRecord && enrollmentStatus === 'ACTIVE' && !onLeave ? (
              <Button
                variant="secondary"
                size="sm"
                aria-label={`Registrar la asistencia de ${name}`}
                onClick={onRecord}
              >
                <Plus aria-hidden="true" />
                Registrar
              </Button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
