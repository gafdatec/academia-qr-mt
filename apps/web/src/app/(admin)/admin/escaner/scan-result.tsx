'use client';

import type { AttendancePersonRef, AttendanceScanResultDto } from '@alq/shared';
import { CircleAlert, CircleCheck, Clock, RotateCw, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { PersonAvatar } from '@/components/people/person-avatar';
import { Button } from '@/components/ui/button';
import { ATTENDANCE_STATUS_LABELS, formatLimaTime } from '@/lib/attendance/labels';
import type { ScanOutcome } from '@/lib/attendance/scan-outcome';
import { formatMoney } from '@/lib/format';
import { fullName } from '@/lib/people/labels';
import { isSafePhotoUrl } from '@/lib/people/photo';
import { OfflineResult } from './offline-result';
import { Card, StudentLine } from './result-card';

/** Big, glanceable answer after each reading (the admin is holding a phone at the gate). */
export function ScanResult({
  outcome,
  retrying,
  onRetry,
  onManual,
  onCharge,
}: {
  outcome: ScanOutcome;
  retrying: boolean;
  onRetry: () => void;
  onManual: () => void;
  /** F8: offline payment of the student of a queued reading with a debt alert. */
  onCharge?: (student: AttendancePersonRef) => void;
}) {
  if (outcome.kind === 'offline')
    return <OfflineResult result={outcome.result} onManual={onManual} onCharge={onCharge} />;
  if (outcome.kind === 'recorded' || outcome.kind === 'already') {
    return <CheckedIn result={outcome.result} again={outcome.kind === 'already'} />;
  }
  if (outcome.kind === 'no-class') {
    return (
      <Card tone="warning" icon={<Clock aria-hidden="true" />} title="Sin clase en este horario">
        <StudentLine student={outcome.student} />
        {outcome.todaySlots.length > 0 ? (
          <ul className="text-sm">
            {outcome.todaySlots.map((s) => (
              <li key={`${s.groupId}-${s.startTime}`}>
                Hoy: {s.groupName} · {s.startTime}–{s.endTime}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm">Hoy no tiene clases en este local.</p>
        )}
        {outcome.makeupCredits > 0 ? (
          <p className="text-sm font-semibold">
            Tiene {outcome.makeupCredits} {outcome.makeupCredits === 1 ? 'crédito' : 'créditos'} de
            recuperación por clases canceladas.
          </p>
        ) : null}
        <Button size="sm" onClick={onManual}>
          Registrar manualmente
        </Button>
      </Card>
    );
  }
  if (outcome.kind === 'retry') {
    return (
      <Card tone="danger" icon={<CircleAlert aria-hidden="true" />} title="No se pudo registrar">
        <p className="text-sm">{outcome.message}</p>
        <Button size="sm" disabled={retrying} onClick={onRetry}>
          <RotateCw aria-hidden="true" />
          Reintentar
        </Button>
      </Card>
    );
  }
  return (
    <Card tone="danger" icon={<CircleAlert aria-hidden="true" />} title={outcome.title}>
      {outcome.student ? <StudentLine student={outcome.student} /> : null}
      <p className="text-sm">{outcome.message}</p>
    </Card>
  );
}

function CheckedIn({ result, again }: { result: AttendanceScanResultDto; again: boolean }) {
  const { attendance, student, debt } = result;
  const late = attendance.status === 'LATE';
  return (
    <Card
      tone={again ? 'neutral' : late ? 'warning' : 'success'}
      icon={<CircleCheck aria-hidden="true" />}
      title={
        again
          ? 'Ya estaba registrado'
          : `${ATTENDANCE_STATUS_LABELS[attendance.status]} · ${formatLimaTime(attendance.checkedInAt)}`
      }
    >
      <div className="flex items-center gap-4">
        <StudentPhoto student={student} />
        <div className="min-w-0 space-y-1">
          <p className="text-xl font-bold break-words text-heading">{fullName(student)}</p>
          <p className="text-sm">
            {attendance.group.name}
            {again
              ? ` · ${ATTENDANCE_STATUS_LABELS[attendance.status]} a las ${formatLimaTime(attendance.checkedInAt)}`
              : null}
          </p>
        </div>
      </div>
      {debt.hasOverdue ? (
        <p
          role="status"
          className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm font-semibold text-warning ring-1 ring-warning/30"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          Cuota vencida: {debt.overdueCharges} {debt.overdueCharges === 1 ? 'cargo' : 'cargos'} por{' '}
          {formatMoney(debt.overdueAmount)}. La asistencia quedó registrada; avisa al apoderado.
        </p>
      ) : null}
    </Card>
  );
}

/** Signed photo for the visual identity check; initials when there is none. */
function StudentPhoto({ student }: { student: AttendanceScanResultDto['student'] }) {
  const [broken, setBroken] = useState(false);
  const url =
    student.photoUrl && !broken && isSafePhotoUrl(student.photoUrl, window.location.origin)
      ? student.photoUrl
      : null;
  return url ? (
    // biome-ignore lint/performance/noImgElement: signed private URL, next/image would proxy and cache it
    <img
      src={url}
      alt={`Foto de ${fullName(student)}`}
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className="size-24 shrink-0 rounded-2xl object-cover"
    />
  ) : (
    <PersonAvatar person={student} className="size-24 rounded-2xl text-2xl" />
  );
}
