'use client';

import type { AttendanceDto } from '@alq/shared';
import { CloudOff, Pencil, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  ATTENDANCE_METHOD_LABELS,
  ATTENDANCE_STATUS_LABELS,
  ATTENDANCE_STATUS_TONES,
  formatLimaTime,
} from '@/lib/attendance/labels';
import { formatCalendarDate, fullName } from '@/lib/people/labels';
import { studentRecordHref } from '@/lib/people/record-links';

/** One attendance record (staff list and student history). */
export function AttendanceRow({
  row,
  showStudent = true,
  showDate = false,
  showSite = false,
  onCorrect,
}: {
  row: AttendanceDto;
  showStudent?: boolean;
  showDate?: boolean;
  showSite?: boolean;
  /** Present only for roles that may correct (SYSTEM/SITE_ADMIN). */
  onCorrect?: (row: AttendanceDto) => void;
}) {
  const name = fullName(row.student);
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0 space-y-1">
        {showStudent ? (
          <Link
            href={studentRecordHref(row.student.id)}
            className="font-semibold break-words text-heading underline-offset-2 hover:underline"
          >
            {name}
          </Link>
        ) : null}
        <p className="text-sm text-muted">
          {showDate ? `${formatCalendarDate(row.sessionDate)} · ` : ''}
          {row.group.name}
          {row.schedule ? ` (${row.schedule.startTime}–${row.schedule.endTime})` : ''} · llegó{' '}
          {formatLimaTime(row.checkedInAt)}
          {showSite ? ` · ${row.site.code}` : ''}
        </p>
        {row.notes ? <p className="text-sm break-words text-ink">Motivo: {row.notes}</p> : null}
        {row.recordedBy ? (
          <p className="text-xs text-muted">Registró: {fullName(row.recordedBy)}</p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={ATTENDANCE_STATUS_TONES[row.status]}>
          {ATTENDANCE_STATUS_LABELS[row.status]}
        </Badge>
        <Badge tone="muted">{ATTENDANCE_METHOD_LABELS[row.method]}</Badge>
        {row.capturedOffline ? (
          <Badge tone="muted" title="Registrada sin conexión y sincronizada después">
            <CloudOff aria-hidden="true" />
            Sin conexión
          </Badge>
        ) : null}
        {row.hadOverdueDebt ? (
          <Badge tone="warning" title="Tenía cuotas vencidas al registrarse (solo aviso)">
            <TriangleAlert aria-hidden="true" />
            Cuota vencida
          </Badge>
        ) : null}
        {onCorrect ? (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Corregir la asistencia de ${name}`}
            onClick={() => onCorrect(row)}
          >
            <Pencil aria-hidden="true" />
            Corregir
          </Button>
        ) : null}
      </div>
    </div>
  );
}
