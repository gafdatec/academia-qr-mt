'use client';

import { Database, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/api/errors';
import { formatDateTime } from '@/lib/format';
import { rosterIsStale } from '@/lib/offline/roster';
import type { SiteRoster } from '@/lib/offline/use-site-roster';
import { cn } from '@/lib/utils';

/** "Copia local: 48 alumnos · 09/11 16:05" with the 24 h warning (§7.6) and a refresh button. */
export function RosterStatus({ copy, online }: { copy: SiteRoster; online: boolean }) {
  const { roster } = copy;
  const stale = roster ? rosterIsStale(roster) : false;
  return (
    <div
      data-tour="scanner-roster"
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm',
        !roster || stale
          ? 'border-warning/40 bg-warning-soft text-warning'
          : 'border-line bg-surface',
      )}
    >
      <p className="flex min-w-0 items-center gap-2">
        <Database aria-hidden="true" className="size-4 shrink-0" />
        {roster ? (
          <span>
            Copia para usar sin conexión: {roster.students.length}{' '}
            {roster.students.length === 1 ? 'alumno' : 'alumnos'} · actualizada el{' '}
            {formatDateTime(new Date(roster.fetchedAt).toISOString())}
            {stale ? '. Tiene más de 24 horas: actualízala cuando haya conexión.' : null}
          </span>
        ) : (
          <span>
            {online
              ? 'Preparando la copia para usar sin conexión…'
              : 'Sin copia local: las lecturas se guardan sin nombre y se validan al sincronizar.'}
          </span>
        )}
      </p>
      {online ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={copy.refreshing}
          onClick={() => void copy.refresh()}
        >
          <RefreshCw aria-hidden="true" className={cn(copy.refreshing && 'animate-spin')} />
          Actualizar
        </Button>
      ) : null}
      {copy.error ? <p className="w-full text-xs text-danger">{errorMessage(copy.error)}</p> : null}
    </div>
  );
}
