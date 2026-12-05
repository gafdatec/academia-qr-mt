'use client';

import { limaToday } from '@alq/shared';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useStudentCalendar } from '@/lib/attendance/attendance-api';
import { calendarRange, formatMonthTitle, monthOf, shiftMonth } from '@/lib/attendance/calendar';
import { cn } from '@/lib/utils';
import { CalendarMonth } from './calendar-month';
import { CalendarMakeups, CalendarSummary } from './calendar-summary';

/**
 * F35 · the student's month (B35): what happened in each class, the month's summary and the
 * makeup classes. Starts on the current Lima month; goes back 36 months and ahead 3, like the
 * API. Reusable outside the record (it only needs the student's id).
 */
export function StudentCalendar({ studentId }: { studentId: string }) {
  const [today] = useState(() => limaToday());
  const [month, setMonth] = useState(() => monthOf(today));
  const [fromKeys, setFromKeys] = useState(false);
  const calendar = useStudentCalendar(studentId, month);
  const { min, max } = calendarRange(calendar.data?.today ?? today);
  const current = monthOf(calendar.data?.today ?? today);
  const go = (delta: number, keys = false) => {
    const next = shiftMonth(month, delta);
    if (next < min || next > max) return;
    setFromKeys(keys);
    setMonth(next);
  };
  const data = calendar.data;
  const stale = data !== undefined && data.month !== month;

  return (
    <section
      data-tour="student-calendar"
      aria-labelledby="student-calendar-title"
      className="space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="student-calendar-title"
          className="flex items-center gap-2 text-lg font-bold text-heading"
        >
          <CalendarDays aria-hidden="true" className="size-5" />
          Calendario de asistencia
        </h2>
        {month !== current ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setFromKeys(false);
              setMonth(current);
            }}
          >
            Este mes
          </Button>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2">
        <Button
          variant="secondary"
          size="sm"
          aria-label="Mes anterior"
          disabled={month <= min}
          onClick={() => go(-1)}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <p
          id="student-calendar-month"
          aria-live="polite"
          className="flex items-center gap-2 text-base font-bold text-heading"
        >
          {formatMonthTitle(month)}
          {stale || calendar.isFetching ? (
            <Spinner className="size-4" label="Cargando mes" />
          ) : null}
        </p>
        <Button
          variant="secondary"
          size="sm"
          aria-label="Mes siguiente"
          disabled={month >= max}
          onClick={() => go(1)}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>

      {calendar.isError && !stale ? (
        <Alert tone="error">
          <p>{errorMessage(calendar.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => calendar.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : data === undefined ? (
        <div className="flex justify-center py-10">
          <Spinner className="size-6" label="Cargando calendario" />
        </div>
      ) : (
        <div
          aria-busy={stale}
          className={cn('space-y-5 transition-opacity', stale && 'pointer-events-none opacity-60')}
        >
          <CalendarMonth
            key={data.month}
            calendar={data}
            labelledBy="student-calendar-month"
            onMonth={(delta) => go(delta, true)}
            focusOnMount={fromKeys}
          />
          <CalendarSummary summary={data.summary} />
          <CalendarMakeups makeups={data.makeups} />
        </div>
      )}
    </section>
  );
}
