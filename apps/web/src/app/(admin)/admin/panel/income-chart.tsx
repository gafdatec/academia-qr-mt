'use client';

import type { DashboardSummary } from '@alq/shared';
import { Wallet } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import {
  formatCompactMoney,
  formatMonth,
  hasIncome,
  moneyToNumber,
} from '@/lib/dashboard/panel-data';
import { formatMoney } from '@/lib/format';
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

type Row = DashboardSummary['incomeByMonth'][number];

/** 12 months: what was billed (charges issued) next to what was collected (valid payments). */
export function IncomeChart({ rows, className }: { rows: Row[]; className?: string }) {
  const data = rows.map((row) => ({
    ...row,
    billedValue: moneyToNumber(row.billed),
    collectedValue: moneyToNumber(row.collected),
  }));
  return (
    <ChartCard
      className={className}
      title="Ingresos de los últimos 12 meses"
      subtitle="Lo emitido en cuotas frente a lo cobrado cada mes"
      legend={
        <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1">
          <LegendItem color={SERIES_1} label="Cobrado" />
          <LegendItem color={SERIES_2} label="Emitido" />
        </ul>
      }
      empty={
        hasIncome(rows) ? undefined : (
          <EmptyState Icon={Wallet} title="Todavía no hay cuotas ni pagos">
            Cuando emitas cuotas y registres pagos, aquí verás lo cobrado frente a lo emitido de
            cada mes.
          </EmptyState>
        )
      }
      table={
        <DataTable
          caption="Ingresos por mes"
          rows={rows}
          rowKey={(row) => row.month}
          columns={[
            {
              header: 'Mes',
              cell: (row) => (
                <span className="first-letter:uppercase">{formatMonth(row.month, true)}</span>
              ),
            },
            { header: 'Emitido', cell: (row) => formatMoney(row.billed), numeric: true },
            { header: 'Cobrado', cell: (row) => formatMoney(row.collected), numeric: true },
          ]}
        />
      }
    >
      <BarChart
        responsive
        data={data}
        barGap={2}
        barCategoryGap="24%"
        style={{ width: '100%', height: CHART_HEIGHT }}
        margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
      >
        <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="0" />
        <XAxis
          dataKey="month"
          tickFormatter={(month: string) => formatMonth(month)}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={{ stroke: GRID }}
          interval="preserveStartEnd"
        />
        <YAxis
          width={64}
          tickFormatter={(value: number) => formatCompactMoney(value)}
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
                  { label: 'Cobrado', value: formatMoney(row.collected), color: SERIES_1 },
                  { label: 'Emitido', value: formatMoney(row.billed), color: SERIES_2 },
                ]}
              />
            ) : null;
          }}
        />
        <Bar
          dataKey="collectedValue"
          name="Cobrado"
          fill={SERIES_1}
          radius={[4, 4, 0, 0]}
          maxBarSize={18}
        />
        <Bar
          dataKey="billedValue"
          name="Emitido"
          fill={SERIES_2}
          radius={[4, 4, 0, 0]}
          maxBarSize={18}
        />
      </BarChart>
    </ChartCard>
  );
}
