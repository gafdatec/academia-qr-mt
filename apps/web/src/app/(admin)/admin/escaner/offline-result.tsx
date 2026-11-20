'use client';

import type { AttendancePersonRef } from '@alq/shared';
import { CircleAlert, Clock, CloudOff, CopyCheck, HandCoins, TriangleAlert } from 'lucide-react';
import { PersonAvatar } from '@/components/people/person-avatar';
import { Button } from '@/components/ui/button';
import { ATTENDANCE_STATUS_LABELS } from '@/lib/attendance/labels';
import { formatDate, formatMoney } from '@/lib/format';
import type { OfflineScanResult } from '@/lib/offline/capture';
import { fullName } from '@/lib/people/labels';
import { Card, StudentLine } from './result-card';

const SENT_LATER = 'Se enviará cuando vuelva la conexión; el servidor confirma el estado final.';

/** Answer of a reading kept on the phone (no connection). Always says it is provisional. */
export function OfflineResult({
  result,
  onManual,
  onCharge,
}: {
  result: OfflineScanResult;
  onManual: () => void;
  onCharge?: (student: AttendancePersonRef) => void;
}) {
  if (result.kind === 'queue' && !result.stored) {
    return (
      <Card tone="danger" icon={<CircleAlert aria-hidden="true" />} title="No se pudo guardar">
        <p className="text-sm">
          Este navegador no permite guardar datos (modo privado o sin espacio). Registra al alumno
          en la lista cuando vuelva la conexión.
        </p>
      </Card>
    );
  }
  if (result.kind === 'queue') {
    const student = result.student;
    const title = result.status
      ? `${ATTENDANCE_STATUS_LABELS[result.status]} · guardado sin conexión`
      : 'Guardado sin conexión';
    return (
      <Card
        tone={result.status === 'LATE' ? 'warning' : 'success'}
        icon={<CloudOff aria-hidden="true" />}
        title={title}
      >
        {result.student ? (
          <div className="flex items-center gap-4">
            <PersonAvatar person={result.student} className="size-16 rounded-2xl text-xl" />
            <div className="min-w-0 space-y-1">
              <p className="text-xl font-bold break-words text-heading">
                {fullName(result.student)}
              </p>
              {result.group ? <p className="text-sm">{result.group.name}</p> : null}
            </div>
          </div>
        ) : (
          <p className="text-sm font-semibold">
            El alumno no está en la copia de este celular (alumno nuevo o copia antigua). El QR es
            auténtico; el servidor revisará si es de este local y si tiene clase.
          </p>
        )}
        {result.debt ? (
          <p
            role="status"
            className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm font-semibold text-warning ring-1 ring-warning/30"
          >
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            Cuota vencida: {result.debt.overdueCharges}{' '}
            {result.debt.overdueCharges === 1 ? 'cargo' : 'cargos'} por{' '}
            {formatMoney(result.debt.overdueAmount)} (según la última copia).
          </p>
        ) : null}
        {result.debt && student && onCharge ? (
          <Button size="sm" variant="secondary" onClick={() => onCharge(student)}>
            <HandCoins aria-hidden="true" />
            Cobrar sin conexión
          </Button>
        ) : null}
        <p className="text-xs text-muted">{SENT_LATER}</p>
      </Card>
    );
  }
  if (result.kind === 'already') {
    return (
      <Card
        tone="neutral"
        icon={<CopyCheck aria-hidden="true" />}
        title="Ya se registró en este celular"
      >
        <StudentLine student={result.student} />
        <p className="text-sm">
          {result.groupName ? `${result.groupName}. ` : null}La lectura anterior está guardada; no
          se registra dos veces.
        </p>
      </Card>
    );
  }
  if (result.kind === 'no-class') {
    return (
      <Card tone="warning" icon={<Clock aria-hidden="true" />} title="Sin clase en este horario">
        <StudentLine student={result.student} />
        {result.todaySlots.length > 0 ? (
          <ul className="text-sm">
            {result.todaySlots.map((s) => (
              <li key={`${s.groupId}-${s.startTime}`}>
                Hoy: {s.groupName} · {s.startTime}–{s.endTime}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm">Según la copia, hoy no tiene clases en este local.</p>
        )}
        <Button size="sm" onClick={onManual}>
          Registrar manualmente
        </Button>
      </Card>
    );
  }
  const refusal = REFUSALS[result.reason];
  return (
    <Card tone="danger" icon={<CircleAlert aria-hidden="true" />} title={refusal.title}>
      <StudentLine student={result.student} />
      <p className="text-sm">
        {result.reason === 'on-leave' && result.until
          ? `Está en descanso hasta el ${formatDate(result.until)}. No se registró asistencia.`
          : refusal.message}
      </p>
    </Card>
  );
}

/** Readings the phone refuses from its copy (nothing is queued). */
const REFUSALS: Record<
  Extract<OfflineScanResult, { kind: 'refused' }>['reason'],
  { title: string; message: string }
> = {
  'qr-replaced': {
    title: 'QR reemplazado',
    message: 'Este código ya no es válido: se generó uno nuevo para el alumno.',
  },
  'not-active': {
    title: 'Alumno no activo',
    message: 'El alumno está suspendido o retirado: no se registra su asistencia.',
  },
  // B13
  'not-enrolled': {
    title: 'ALUMNO NO MATRICULADO',
    message:
      'Según la copia de este celular no tiene una matrícula vigente en este local. No se registró asistencia.',
  },
  paused: {
    title: 'Matrícula en pausa',
    message: 'La matrícula del alumno está en pausa. No se registró asistencia.',
  },
  'on-leave': {
    title: 'Alumno en descanso',
    message: 'El alumno está en descanso. No se registró asistencia.',
  },
};
