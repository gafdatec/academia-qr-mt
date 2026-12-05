import type { DashboardSummary } from '@alq/shared';
import { Grid3x3 } from 'lucide-react';
import {
  formatHour,
  heatmapGrid,
  heatStep,
  WEEKDAYS,
  WEEKDAYS_LONG,
} from '@/lib/dashboard/panel-data';
import { formatCount } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ChartCard, DataTable, EmptyState } from './chart-card';

/** Single-hue scale (light → dark) mixed from the chart blue over the card surface. */
const STEP_MIX = [0, 18, 36, 56, 78, 100];
const stepColor = (step: number) =>
  step === 0
    ? 'var(--color-mist)'
    : `color-mix(in oklab, var(--color-info) ${STEP_MIX[step]}%, var(--color-surface))`;

/** Attendances by weekday and hour (Lima): when the academy is busiest. */
export function AttendanceHeatmap({
  rows,
  className,
}: {
  rows: DashboardSummary['heatmap'];
  className?: string;
}) {
  const grid = heatmapGrid(rows);
  const tableRows = grid
    ? WEEKDAYS_LONG.map((day, index) => ({ day, counts: grid.cells[index] ?? [] }))
    : [];
  return (
    <ChartCard
      className={className}
      title="Horas con más asistencia"
      subtitle="Asistencias registradas por día y hora (hora de Lima)"
      empty={
        grid ? undefined : (
          <EmptyState Icon={Grid3x3} title="Todavía no hay asistencias">
            Al tomar asistencia con el escáner verás aquí los días y horas de más movimiento.
          </EmptyState>
        )
      }
      table={
        grid ? (
          <DataTable
            caption="Asistencias por día y hora"
            rows={tableRows}
            rowKey={(row) => row.day}
            columns={[
              { header: 'Día', cell: (row) => row.day },
              ...grid.hours.map((hour, hourIndex) => ({
                header: formatHour(hour),
                cell: (row: (typeof tableRows)[number]) => formatCount(row.counts[hourIndex] ?? 0),
                numeric: true,
              })),
            ]}
          />
        ) : null
      }
    >
      {grid ? (
        <div aria-hidden="true" className="overflow-x-auto">
          <div
            className="grid min-w-max gap-0.5 text-xs text-muted"
            style={{
              gridTemplateColumns: `2.5rem repeat(${grid.hours.length}, minmax(1.5rem, 1fr))`,
            }}
          >
            <span />
            {grid.hours.map((hour) => (
              <span key={hour} className="pb-1 text-center tabular-nums">
                {hour}
              </span>
            ))}
            {WEEKDAYS.map((day, dayIndex) => (
              <div key={day} className="contents">
                <span className="flex items-center">{day}</span>
                {grid.hours.map((hour, hourIndex) => {
                  const count = grid.cells[dayIndex]?.[hourIndex] ?? 0;
                  const step = heatStep(count, grid.max);
                  return (
                    <div
                      key={hour}
                      title={`${WEEKDAYS_LONG[dayIndex]} ${formatHour(hour)}: ${formatCount(count)} ${count === 1 ? 'asistencia' : 'asistencias'}`}
                      className={cn(
                        'h-6 rounded-sm',
                        step > 0 && 'hover:outline-2 hover:outline-heading',
                      )}
                      style={{ background: stepColor(step) }}
                    />
                  );
                })}
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-end gap-1.5 text-xs text-muted">
            <span>Menos</span>
            {[1, 2, 3, 4, 5].map((step) => (
              <span
                key={step}
                className="size-3 rounded-sm"
                style={{ background: stepColor(step) }}
              />
            ))}
            <span>Más</span>
          </div>
        </div>
      ) : null}
    </ChartCard>
  );
}
