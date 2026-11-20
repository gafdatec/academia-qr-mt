'use client';

import { type AttendanceStatusName, limaToday } from '@alq/shared';
import { CalendarCheck, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import {
  ATTENDANCE_STATUS_LABELS,
  ATTENDANCE_STATUS_TONES,
  formatLimaTime,
} from '@/lib/attendance/labels';
import { formatLongDate } from '@/lib/format';
import {
  countStatuses,
  dayStatuses,
  firstCalendarMonth,
  monthGrid,
  monthLabel,
  monthOf,
  shiftMonth,
} from '@/lib/portal/calendar';
import { useMonthAttendance } from '@/lib/portal/portal-api';
import { cn } from '@/lib/utils';

/** Letter + colour: the status never depends on colour alone. */
const MARKS: Record<AttendanceStatusName, { letter: string; cell: string }> = {
  PRESENT: { letter: 'P', cell: 'bg-success-soft text-success ring-1 ring-success/30' },
  LATE: { letter: 'T', cell: 'bg-warning-soft text-warning ring-1 ring-warning/30' },
  EXCUSED: { letter: 'J', cell: 'bg-accent-soft text-heading' },
  ABSENT: { letter: 'F', cell: 'bg-danger-soft text-danger ring-1 ring-danger/30' },
};
const ORDER: readonly AttendanceStatusName[] = ['PRESENT', 'LATE', 'EXCUSED', 'ABSENT'];
const WEEK_HEADS = [
  ['L', 'lunes'],
  ['M', 'martes'],
  ['M', 'miércoles'],
  ['J', 'jueves'],
  ['V', 'viernes'],
  ['S', 'sábado'],
  ['D', 'domingo'],
] as const;

/**
 * Attendance by month (B8 `GET /students/:id/attendance`, one month per request). Families see
 * what was recorded: day, group, arrival time and status; never staff notes.
 */
export function ChildAttendance({
  studentId,
  enrollmentDate,
}: {
  studentId: string;
  enrollmentDate: string;
}) {
  const today = limaToday();
  const current = monthOf(today);
  const first = firstCalendarMonth(today, enrollmentDate);
  const [month, setMonth] = useState(current);
  const history = useMonthAttendance(studentId, month);
  const records = history.data?.items ?? [];
  const byDay = dayStatuses(records);
  const counts = countStatuses(records);
  const label = monthLabel(month);

  return (
    <section className="space-y-3" aria-labelledby="child-attendance-title">
      <h2
        id="child-attendance-title"
        className="flex items-center gap-2 text-lg font-bold text-heading"
      >
        <CalendarCheck aria-hidden="true" className="size-5" />
        Asistencias
      </h2>
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="secondary"
          size="sm"
          aria-label="Mes anterior"
          disabled={month <= first}
          onClick={() => setMonth((m) => shiftMonth(m, -1))}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <p aria-live="polite" className="font-semibold text-heading first-letter:uppercase">
          {label}
        </p>
        <Button
          variant="secondary"
          size="sm"
          aria-label="Mes siguiente"
          disabled={month >= current}
          onClick={() => setMonth((m) => shiftMonth(m, 1))}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
      {history.isPending ? (
        <Spinner label="Cargando asistencias" />
      ) : history.isError ? (
        <Alert tone="error">
          <p>{errorMessage(history.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => history.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : (
        <>
          <table className="w-full table-fixed border-separate border-spacing-1 text-center text-sm">
            <caption className="sr-only">Asistencias de {label}</caption>
            <thead>
              <tr>
                {WEEK_HEADS.map(([short, long]) => (
                  <th key={long} scope="col" className="py-1 text-xs font-semibold text-muted">
                    <span aria-hidden="true">{short}</span>
                    <span className="sr-only">{long}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {monthGrid(month).map((week) => (
                <tr key={week.find((day) => day !== null)}>
                  {week.map((day, index) => {
                    if (day === null) {
                      // biome-ignore lint/suspicious/noArrayIndexKey: padding cells have no identity
                      return <td key={`pad-${index}`} />;
                    }
                    const status = byDay.get(day);
                    return (
                      <td key={day} className="p-0">
                        <span
                          className={cn(
                            'flex h-11 flex-col items-center justify-center rounded-lg leading-none tabular-nums',
                            status ? MARKS[status].cell : 'text-muted',
                            day === today && 'outline-2 outline-heading',
                          )}
                        >
                          <span aria-hidden="true">{Number(day.slice(8))}</span>
                          {status ? (
                            <span aria-hidden="true" className="mt-0.5 text-[0.65rem] font-bold">
                              {MARKS[status].letter}
                            </span>
                          ) : null}
                          <span className="sr-only">
                            {formatLongDate(day)}
                            {status ? `: ${ATTENDANCE_STATUS_LABELS[status]}` : ''}
                            {day === today ? ' (hoy)' : ''}
                          </span>
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <ul
            className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink"
            aria-label="Resumen del mes"
          >
            {ORDER.map((status) => (
              <li key={status} className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={cn(
                    'inline-flex size-5 items-center justify-center rounded text-[0.65rem] font-bold',
                    MARKS[status].cell,
                  )}
                >
                  {MARKS[status].letter}
                </span>
                {ATTENDANCE_STATUS_LABELS[status]}: <strong>{counts[status]}</strong>
              </li>
            ))}
          </ul>
          {records.length === 0 ? (
            <p className="text-sm text-muted">No hay asistencias registradas en este mes.</p>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line text-sm">
              {records.map((row) => (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                >
                  <span className="min-w-0">
                    <span className="block font-semibold text-ink first-letter:uppercase">
                      {formatLongDate(row.sessionDate)}
                    </span>
                    <span className="block text-muted">
                      {row.group.name}
                      {row.schedule ? ` (${row.schedule.startTime}–${row.schedule.endTime})` : ''}
                      {row.status === 'PRESENT' || row.status === 'LATE'
                        ? ` · llegó ${formatLimaTime(row.checkedInAt)}`
                        : ''}
                    </span>
                  </span>
                  <Badge tone={ATTENDANCE_STATUS_TONES[row.status]}>
                    {ATTENDANCE_STATUS_LABELS[row.status]}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
