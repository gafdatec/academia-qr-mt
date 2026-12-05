'use client';

import type { DashboardPeriod } from '@alq/shared';
import { PERIOD_OPTIONS } from '@/lib/dashboard/panel-data';
import { cn } from '@/lib/utils';

/** Period of the KPIs (B35 `period`): one row of segmented choices (radio group). */
export function PeriodPicker({
  value,
  onChange,
}: {
  value: DashboardPeriod;
  onChange: (period: DashboardPeriod) => void;
}) {
  return (
    <fieldset
      data-tour="period"
      className="inline-flex rounded-lg border border-line bg-surface p-0.5"
    >
      <legend className="sr-only">Periodo del resumen</legend>
      {PERIOD_OPTIONS.map((option) => (
        <label
          key={option.key}
          className={cn(
            'inline-flex min-h-9 pointer-coarse:min-h-11 cursor-pointer items-center rounded-md px-3 text-sm font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus',
            value === option.key
              ? 'bg-primary text-on-primary'
              : 'text-heading hover:bg-accent-soft',
          )}
        >
          <input
            type="radio"
            name="dashboard-period"
            value={option.key}
            checked={value === option.key}
            onChange={() => onChange(option.key)}
            className="sr-only"
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}
