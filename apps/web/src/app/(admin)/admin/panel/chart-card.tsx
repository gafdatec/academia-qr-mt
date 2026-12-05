'use client';

import { ChartColumn, type LucideIcon, Table2 } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * F34 · card of one panel chart: title, what it covers, the chart, and "Ver tabla" (the same
 * numbers as a table, for screen readers, exact values and print). With `empty` the card shows
 * a short explanation instead of an empty plot, and no table toggle.
 */
export function ChartCard({
  title,
  subtitle,
  table,
  empty,
  children,
  legend,
  className,
  tour,
}: {
  title: string;
  subtitle?: ReactNode;
  /** The table view (same data as the chart). */
  table: ReactNode;
  /** Empty state shown instead of the chart and the table. */
  empty?: ReactNode;
  children: ReactNode;
  /** Legend above the plot (series of two or more). */
  legend?: ReactNode;
  className?: string;
  tour?: string;
}) {
  const id = useId();
  const [asTable, setAsTable] = useState(false);
  const Icon = asTable ? ChartColumn : Table2;
  return (
    <section
      aria-labelledby={`${id}-t`}
      data-tour={tour}
      className={cn(
        'flex min-w-0 flex-col rounded-xl border border-line bg-surface p-4 sm:p-5',
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 space-y-0.5">
          <h2 id={`${id}-t`} className="font-semibold text-heading">
            {title}
          </h2>
          {subtitle ? <p className="text-sm text-muted">{subtitle}</p> : null}
        </div>
        {empty ? null : (
          <button
            type="button"
            aria-pressed={asTable}
            aria-label={`${asTable ? 'Ver gráfico' : 'Ver tabla'}: ${title}`}
            onClick={() => setAsTable((value) => !value)}
            className="inline-flex min-h-9 pointer-coarse:min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-line px-3 text-sm font-semibold text-heading hover:bg-accent-soft"
          >
            <Icon aria-hidden="true" className="size-4" />
            {asTable ? 'Ver gráfico' : 'Ver tabla'}
          </button>
        )}
      </div>
      <div className="mt-4 min-w-0 flex-1">
        {empty ? (
          empty
        ) : asTable ? (
          <div className="max-h-80 overflow-auto rounded-lg border border-line">{table}</div>
        ) : (
          <>
            {legend}
            {children}
          </>
        )}
      </div>
    </section>
  );
}

/** Short explanation of why a chart has nothing to show (and what fills it). */
export function EmptyState({
  Icon,
  title,
  children,
}: {
  Icon: LucideIcon;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line px-4 py-8 text-center">
      <span className="inline-flex size-10 items-center justify-center rounded-full bg-accent-soft text-heading">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <p className="font-semibold text-heading">{title}</p>
      {children ? <p className="max-w-sm text-sm text-muted">{children}</p> : null}
    </div>
  );
}

export interface Column<Row> {
  header: string;
  cell: (row: Row) => ReactNode;
  /** Numbers align right with tabular digits. */
  numeric?: boolean;
}

/** Plain data table of a chart's "Ver tabla" view (first column = row header). */
export function DataTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
}: {
  caption: string;
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
}) {
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{caption}</caption>
      <thead className="sticky top-0 bg-surface">
        <tr className="border-b border-line">
          {columns.map((column) => (
            <th
              key={column.header}
              scope="col"
              className={cn(
                'px-3 py-2 font-semibold text-muted',
                column.numeric ? 'text-right' : 'text-left',
              )}
            >
              {column.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {rows.map((row) => (
          <tr key={rowKey(row)}>
            {columns.map((column, index) => {
              const Cell = index === 0 ? 'th' : 'td';
              return (
                <Cell
                  key={column.header}
                  scope={index === 0 ? 'row' : undefined}
                  className={cn(
                    'px-3 py-2 text-ink',
                    index === 0 && 'text-left font-medium',
                    column.numeric && 'text-right tabular-nums',
                  )}
                >
                  {column.cell(row)}
                </Cell>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Legend entry: a swatch (identity) next to the name in text ink (never the series color). */
export function LegendItem({ color, label }: { color: string; label: string }) {
  return (
    <li className="inline-flex items-center gap-1.5 text-sm text-ink">
      <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: color }} />
      {label}
    </li>
  );
}
