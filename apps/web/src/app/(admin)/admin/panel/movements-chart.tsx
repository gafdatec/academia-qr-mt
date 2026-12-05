'use client';

import type { DashboardSummary } from '@alq/shared';
import { UserPlus } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import { formatMonth, hasMovements } from '@/lib/dashboard/panel-data';
import { formatCount } from '@/lib/format';
import { ChartCard, DataTable, EmptyState, LegendItem } from './chart-card';
import {
  AXIS_TICK,
  CHART_HEIGHT,
  ChartTooltip,
  CURSOR,
  GRID,
  hoveredRow,
  SERIES_1,
  SERIES_2,
} from './chart-theme';

type Row = DashboardSummary['movements'][number];

/** Students who joined and who left, month by month (12 months). */
export function MovementsChart({ rows, className }: { rows: Row[]; className?: string }) {
  return (
    <ChartCard
      className={className}
      title="Altas y bajas por mes"
      subtitle="Alumnos inscritos y retirados en los últimos 12 meses"
      legend={
        <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1">
          <LegendItem color={SERIES_1} label="Altas" />
          <LegendItem color={SERIES_2} label="Bajas" />
        </ul>
      }
      empty={
        hasMovements(rows) ? undefined : (
          <EmptyState Icon={UserPlus} title="Sin altas ni bajas en 12 meses">
            Cada alumno que inscribas o retires se cuenta aquí en el mes en que ocurrió.
          </EmptyState>
        )
      }
      table={
        <DataTable
          caption="Altas y bajas por mes"
          rows={rows}
          rowKey={(row) => row.month}
          columns={[
            {
              header: 'Mes',
              cell: (row) => (
                <span className="first-letter:uppercase">{formatMonth(row.month, true)}</span>
              ),
            },
            { header: 'Altas', cell: (row) => formatCount(row.joined), numeric: true },
            { header: 'Bajas', cell: (row) => formatCount(row.left), numeric: true },
          ]}
        />
      }
    >
      <BarChart
        responsive
        data={rows}
        barGap={2}
        barCategoryGap="24%"
        style={{ width: '100%', height: CHART_HEIGHT }}
        margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
      >
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis
          dataKey="month"
          tickFormatter={(month: string) => formatMonth(month)}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={{ stroke: GRID }}
          interval="preserveStartEnd"
        />
        <YAxis
          width={36}
          allowDecimals={false}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip
          cursor={CURSOR}
          content={({ active, payload }) => {
            const row = hoveredRow<Row>(active, payload);
            return row ? (
              <ChartTooltip
                title={formatMonth(row.month, true)}
                rows={[
                  { label: 'Altas', value: formatCount(row.joined), color: SERIES_1 },
                  { label: 'Bajas', value: formatCount(row.left), color: SERIES_2 },
                ]}
              />
            ) : null;
          }}
        />
        <Bar dataKey="joined" name="Altas" fill={SERIES_1} radius={[4, 4, 0, 0]} maxBarSize={18} />
        <Bar dataKey="left" name="Bajas" fill={SERIES_2} radius={[4, 4, 0, 0]} maxBarSize={18} />
      </BarChart>
    </ChartCard>
  );
}
