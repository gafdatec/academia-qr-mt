'use client';

import type { DashboardSummary } from '@alq/shared';
import { Users } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { GROUPS_HREF, groupRecordHref } from '@/lib/catalog/links';
import { formatRate, sortOccupancy } from '@/lib/dashboard/panel-data';
import { formatCount } from '@/lib/format';
import { ChartCard, DataTable, EmptyState } from './chart-card';

/** Groups shown before "Ver todos" (B35 returns every group: the table always has them all). */
const PREVIEW = 6;

/** Enrolled students against each group's capacity (fullest first). */
export function OccupancyList({
  rows,
  className,
}: {
  rows: DashboardSummary['occupancy'];
  className?: string;
}) {
  const [all, setAll] = useState(false);
  const sorted = sortOccupancy(rows);
  const visible = all ? sorted : sorted.slice(0, PREVIEW);
  return (
    <ChartCard
      className={className}
      title="Ocupación por grupo"
      subtitle="Matriculados frente al cupo"
      empty={
        rows.length === 0 ? (
          <EmptyState Icon={Users} title="Todavía no hay grupos">
            Crea grupos en{' '}
            <Link
              href={GROUPS_HREF}
              className="font-semibold text-accent underline-offset-4 hover:underline"
            >
              Grupos
            </Link>{' '}
            para ver cuánto cupo les queda.
          </EmptyState>
        ) : undefined
      }
      table={
        <DataTable
          caption="Ocupación por grupo"
          rows={sorted}
          rowKey={(row) => row.groupId}
          columns={[
            { header: 'Grupo', cell: (row) => `${row.name} · ${row.siteName}` },
            { header: 'Matriculados', cell: (row) => formatCount(row.enrolled), numeric: true },
            {
              header: 'Cupo',
              cell: (row) => (row.capacity === null ? 'Sin cupo' : formatCount(row.capacity)),
              numeric: true,
            },
            { header: 'Ocupación', cell: (row) => formatRate(row.rate), numeric: true },
          ]}
        />
      }
    >
      <ul className="space-y-3">
        {visible.map((row) => {
          const over = row.rate !== null && row.rate > 100;
          return (
            <li key={row.groupId}>
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 truncate">
                  <Link
                    href={groupRecordHref(row.groupId)}
                    className="font-medium text-heading underline-offset-4 hover:underline"
                  >
                    {row.name}
                  </Link>
                  <span className="text-sm text-muted"> · {row.siteName}</span>
                </p>
                <p className="shrink-0 text-sm tabular-nums text-ink">
                  {over ? (
                    <Badge tone="warning" className="mr-2">
                      Sobrecupo
                    </Badge>
                  ) : null}
                  {row.capacity === null
                    ? `${formatCount(row.enrolled)} · sin cupo`
                    : `${formatCount(row.enrolled)} de ${formatCount(row.capacity)}`}
                </p>
              </div>
              <div aria-hidden="true" className="mt-1.5 h-2 overflow-hidden rounded-full bg-mist">
                {row.rate === null ? null : (
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, row.rate)}%`,
                      background: over ? 'var(--color-warning-solid)' : 'var(--color-info)',
                    }}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {sorted.length > PREVIEW ? (
        <Button variant="link" className="mt-3" onClick={() => setAll((value) => !value)}>
          {all ? 'Ver menos' : `Ver todos (${sorted.length})`}
        </Button>
      ) : null}
    </ChartCard>
  );
}
