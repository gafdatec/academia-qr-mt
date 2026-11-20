import type { DashboardSummary } from '@alq/shared';
import { useId } from 'react';
import { formatCount, formatLongDate, formatShortWeekday } from '@/lib/format';

/**
 * Attendances of the last 7 days: one series, thin rounded bars on a recessive baseline, today
 * labeled directly, a hover tooltip per column and an equivalent table for screen readers.
 */
export function AttendanceWeekChart({ week }: { week: DashboardSummary['week'] }) {
  const id = useId();
  const max = Math.max(1, ...week.map((d) => d.count));
  const last = week.length - 1;
  return (
    <section
      aria-labelledby={`${id}-t`}
      className="rounded-xl border border-line bg-surface p-4 sm:p-5"
    >
      <h2 id={`${id}-t`} className="font-semibold text-heading">
        Asistencias de los últimos 7 días
      </h2>
      <div aria-hidden="true" className="mt-4 flex h-44 items-end gap-2 border-b border-line">
        {week.map((day, index) => (
          <div key={day.date} className="group relative flex h-full flex-1 flex-col justify-end">
            <span
              className={
                index === last
                  ? 'mb-1 text-center text-xs font-semibold text-heading tabular-nums'
                  : 'pointer-events-none absolute -top-1 left-1/2 z-10 -translate-x-1/2 rounded-md bg-brand-950 px-2 py-1 text-xs font-semibold whitespace-nowrap text-white tabular-nums opacity-0 transition-opacity group-hover:opacity-100'
              }
            >
              {formatCount(day.count)}
            </span>
            <div
              className={
                index === last
                  ? 'mx-auto w-full max-w-9 rounded-t bg-primary'
                  : 'mx-auto w-full max-w-9 rounded-t bg-info group-hover:bg-primary'
              }
              style={{ height: `${Math.max(day.count > 0 ? 2 : 0, (day.count / max) * 85)}%` }}
            />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="mt-2 flex gap-2 text-center text-xs text-muted">
        {week.map((day, index) => (
          <span
            key={day.date}
            className={index === last ? 'flex-1 font-semibold text-heading' : 'flex-1'}
          >
            {index === last ? 'Hoy' : formatShortWeekday(day.date)}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>Asistencias por día</caption>
        <thead>
          <tr>
            <th scope="col">Día</th>
            <th scope="col">Asistencias</th>
          </tr>
        </thead>
        <tbody>
          {week.map((day) => (
            <tr key={day.date}>
              <th scope="row">{formatLongDate(day.date)}</th>
              <td>{day.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
