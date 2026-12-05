import type { CalendarMakeupDto, StudentCalendarSummaryDto } from '@alq/shared';
import { CalendarClock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { formatRate, MAKEUP_STATUS_LABELS, MAKEUP_STATUS_TONES } from '@/lib/attendance/calendar';
import { formatCount } from '@/lib/format';
import { formatCalendarDate } from '@/lib/people/labels';
import { KindChip } from './calendar-month';

type CountKey = Exclude<keyof StudentCalendarSummaryDto, 'expected' | 'rate'>;

const COUNTS: readonly {
  key: CountKey;
  kind: 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED' | 'MAKEUP' | 'LEAVE' | 'CANCELLED';
  label: string;
  always: boolean;
}[] = [
  { key: 'present', kind: 'PRESENT', label: 'Presentes', always: true },
  { key: 'late', kind: 'LATE', label: 'Tardanzas', always: true },
  { key: 'absent', kind: 'ABSENT', label: 'Faltas', always: true },
  { key: 'excused', kind: 'EXCUSED', label: 'Justificadas', always: true },
  { key: 'makeup', kind: 'MAKEUP', label: 'Recuperaciones', always: false },
  { key: 'leave', kind: 'LEAVE', label: 'Descansos', always: false },
  { key: 'cancelled', kind: 'CANCELLED', label: 'Canceladas', always: false },
];

/** The month in numbers: the rate counts presents and lates over the classes that were due. */
export function CalendarSummary({ summary }: { summary: StudentCalendarSummaryDto }) {
  const attended = summary.present + summary.late;
  return (
    <section aria-labelledby="calendar-summary-title" className="space-y-3">
      <h3 id="calendar-summary-title" className="text-base font-bold text-heading">
        Resumen del mes
      </h3>
      {summary.rate === null ? (
        <p className="text-sm text-muted">
          Todavía no hay clases que contar en este mes. Las programadas cuentan cuando pasan.
        </p>
      ) : (
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-3xl font-bold tracking-tight text-heading tabular-nums">
            {formatRate(summary.rate)}
          </span>
          <span className="text-sm text-muted">
            de asistencia · {formatCount(attended)} de {formatCount(summary.expected)}{' '}
            {summary.expected === 1 ? 'clase' : 'clases'}
          </span>
        </p>
      )}
      <dl className="grid grid-cols-2 gap-2 text-sm">
        {COUNTS.filter((c) => c.always || summary[c.key] > 0).map((c) => (
          <div
            key={c.key}
            className="flex items-center justify-between gap-2 rounded-lg bg-mist px-3 py-2"
          >
            <dt className="inline-flex items-center gap-2 text-ink">
              <KindChip entry={{ kind: c.kind }} />
              {c.label}
            </dt>
            <dd className="font-bold text-heading tabular-nums">{formatCount(summary[c.key])}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function makeupLine(m: CalendarMakeupDto): string {
  if (m.status === 'USED' && m.usedOn) return `Usada el ${formatCalendarDate(m.usedOn)}`;
  if (m.status === 'EXPIRED') return `Venció el ${formatCalendarDate(m.expiresOn)}`;
  return `Vence el ${formatCalendarDate(m.expiresOn)}`;
}

/**
 * Makeup classes of the month (B10 credits): the ones from classes cancelled or used this month
 * and every one still available. They are used from the scanner or the manual record.
 */
export function CalendarMakeups({ makeups }: { makeups: CalendarMakeupDto[] }) {
  const available = makeups.filter((m) => m.status === 'AVAILABLE').length;
  return (
    <section aria-labelledby="calendar-makeups-title" className="space-y-3">
      <h3
        id="calendar-makeups-title"
        className="flex items-center gap-2 text-base font-bold text-heading"
      >
        <CalendarClock aria-hidden="true" className="size-4" />
        Clases de recuperación
      </h3>
      {makeups.length === 0 ? (
        <p className="text-sm text-muted">
          Ninguna en este mes. Se generan cuando la academia cancela una clase de su grupo.
        </p>
      ) : (
        <>
          <p className="text-sm text-ink">
            {available === 0
              ? 'Ninguna disponible ahora.'
              : available === 1
                ? '1 disponible: se usa al registrar su asistencia en otra clase del local.'
                : `${available} disponibles: se usan al registrar su asistencia en otra clase del local.`}
          </p>
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line text-sm">
            {makeups.map((m) => (
              <li
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <span className="min-w-0">
                  <span className="block font-semibold text-ink">
                    {m.groupName} · {formatCalendarDate(m.cancelledOn)}
                  </span>
                  <span className="block text-muted">{makeupLine(m)}</span>
                  {m.reason ? <span className="block text-muted">Motivo: {m.reason}</span> : null}
                </span>
                <Badge tone={MAKEUP_STATUS_TONES[m.status]}>{MAKEUP_STATUS_LABELS[m.status]}</Badge>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
