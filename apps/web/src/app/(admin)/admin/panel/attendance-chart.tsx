'use client';

import type { DashboardSummary } from '@alq/shared';
import { CalendarCheck } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDayMonth, formatRate, hasExpectedClasses } from '@/lib/dashboard/panel-data';
import { formatCount, formatLongDate } from '@/lib/format';
import { ChartCard, DataTable, EmptyState } from './chart-card';
import { AXIS_TICK, CHART_HEIGHT, ChartTooltip, GRID, hoveredRow, SERIES_1 } from './chart-theme';

type Row = DashboardSummary['attendanceDaily'][number];

/**
 * Attendance rate of the last 30 days (attended / expected). Days without classes leave a gap
 * instead of a fake 0 %. The subtitle keeps today's count (the old "Asistencias de hoy" tile).
 */
export function AttendanceChart({
  rows,
  today,
  className,
}: {
  rows: Row[];
  today: DashboardSummary['attendanceToday'];
  className?: string;
}) {
  const attendedToday = today.present + today.late;
  const subtitle =
    today.expected === 0
      ? 'Asistidos sobre esperados por día · hoy no hay clases programadas'
      : `Asistidos sobre esperados por día · hoy ${formatCount(attendedToday)} de ${formatCount(today.expected)} (${formatCount(today.late)} con tardanza)`;
  return (
    <ChartCard
      className={className}
      title="Asistencia de los últimos 30 días"
      subtitle={subtitle}
      empty={
        hasExpectedClasses(rows) ? undefined : (
          <EmptyState Icon={CalendarCheck} title="Sin clases en los últimos 30 días">
            Crea grupos con horario y matricula alumnos: la tasa de asistencia aparece en cuanto
            haya clases programadas.
          </EmptyState>
        )
      }
      table={
        <DataTable
          caption="Asistencia por día"
          rows={[...rows].reverse()}
          rowKey={(row) => row.date}
          columns={[
            {
              header: 'Día',
              cell: (row) => (
                <span className="first-letter:uppercase">{formatLongDate(row.date)}</span>
              ),
            },
            { header: 'Asistidos', cell: (row) => formatCount(row.attended), numeric: true },
            { header: 'Esperados', cell: (row) => formatCount(row.expected), numeric: true },
            { header: 'Tasa', cell: (row) => formatRate(row.rate), numeric: true },
          ]}
        />
      }
    >
      <AreaChart
        responsive
        data={rows}
        style={{ width: '100%', height: CHART_HEIGHT }}
        margin={{ top: 12, right: 8, bottom: 0, left: 0 }}
      >
        <defs>
          <linearGradient id="alq-attendance-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={SERIES_1} stopOpacity={0.25} />
            <stop offset="100%" stopColor={SERIES_1} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis
          dataKey="date"
          tickFormatter={(date: string) => formatDayMonth(date)}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={{ stroke: GRID }}
          minTickGap={24}
        />
        <YAxis
          width={52}
          domain={[0, 100]}
          ticks={[0, 25, 50, 75, 100]}
          tickFormatter={(value: number) => `${value} %`}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip
          cursor={{ stroke: 'var(--color-field)', strokeWidth: 1 }}
          content={({ active, payload }) => {
            const row = hoveredRow<Row>(active, payload);
            if (!row) return null;
            return (
              <ChartTooltip
                title={formatLongDate(row.date)}
                rows={
                  row.expected === 0
                    ? [{ label: 'Sin clases programadas', value: '—' }]
                    : [
                        { label: 'Tasa', value: formatRate(row.rate), color: SERIES_1 },
                        {
                          label: 'Asistidos',
                          value: `${formatCount(row.attended)} de ${formatCount(row.expected)}`,
                        },
                      ]
                }
              />
            );
          }}
        />
        <Area
          type="monotone"
          dataKey="rate"
          name="Tasa de asistencia"
          stroke={SERIES_1}
          strokeWidth={2}
          fill="url(#alq-attendance-fill)"
          connectNulls={false}
          dot={false}
          activeDot={{ r: 5, stroke: 'var(--color-surface)', strokeWidth: 2 }}
        />
      </AreaChart>
    </ChartCard>
  );
}
