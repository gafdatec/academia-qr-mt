import type { ReactNode } from 'react';

/**
 * F34 · Recharts look of the panel, written against the theme tokens (light and dark switch by
 * themselves): one blue series (`info`), a second orange one (`chart-2`, validated against it
 * for color blindness), recessive grid and axes, text in text inks, never in a series color.
 */
export const SERIES_1 = 'var(--color-info)';
export const SERIES_2 = 'var(--color-chart-2)';
export const GRID = 'var(--color-line)';
export const AXIS_TICK = { fill: 'var(--color-muted)', fontSize: 12 } as const;
export const CHART_HEIGHT = 240;
/** Hover band behind the hovered column / point. */
export const CURSOR = { fill: 'var(--color-accent-soft)', opacity: 0.6 } as const;

export interface TooltipRow {
  label: string;
  value: string;
  color?: string;
}

/** Card shown on hover: the column's title and one row per series (swatch + name + value). */
export function ChartTooltip({
  title,
  rows,
  note,
}: {
  title: string;
  rows: TooltipRow[];
  note?: ReactNode;
}) {
  return (
    <div className="min-w-40 rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-lg">
      <p className="font-semibold text-heading first-letter:uppercase">{title}</p>
      <ul className="mt-1 space-y-0.5">
        {rows.map((row) => (
          <li key={row.label} className="flex items-center justify-between gap-4 text-ink">
            <span className="inline-flex items-center gap-1.5">
              {row.color ? (
                <span
                  aria-hidden="true"
                  className="size-2.5 rounded-sm"
                  style={{ background: row.color }}
                />
              ) : null}
              {row.label}
            </span>
            <span className="font-semibold tabular-nums">{row.value}</span>
          </li>
        ))}
      </ul>
      {note ? <p className="mt-1 text-xs text-muted">{note}</p> : null}
    </div>
  );
}

/** The row behind the hovered mark (Recharts passes it in `payload[0].payload`). */
export function hoveredRow<Row>(active: boolean | undefined, payload: unknown): Row | null {
  if (!active || !Array.isArray(payload) || payload.length === 0) return null;
  const first: unknown = payload[0];
  if (typeof first !== 'object' || first === null || !('payload' in first)) return null;
  return (first as { payload: Row }).payload;
}
