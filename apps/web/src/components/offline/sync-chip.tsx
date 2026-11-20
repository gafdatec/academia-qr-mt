'use client';

import { CloudOff, CloudUpload, RefreshCw, ShieldX, TriangleAlert, Wifi } from 'lucide-react';
import Link from 'next/link';
import { useOffline } from '@/lib/offline/offline-context';
import { cn } from '@/lib/utils';

export const SYNC_HREF = '/admin/sincronizacion';

/** Pure: what the chip says (unit-tested). */
export function chipState(state: {
  online: boolean;
  source: 'server' | 'device';
  syncing: boolean;
  deviceRevoked: boolean;
  pending: number;
  conflicts: number;
}): { label: string; tone: 'ok' | 'busy' | 'warn' | 'off' | 'danger' } {
  if (state.deviceRevoked) return { label: 'Celular bloqueado', tone: 'danger' };
  if (!state.online || state.source === 'device') {
    return {
      label: state.pending > 0 ? `Sin conexión · ${state.pending}` : 'Sin conexión',
      tone: 'off',
    };
  }
  if (state.syncing) return { label: `Sincronizando (${state.pending})`, tone: 'busy' };
  if (state.pending > 0) return { label: `Por enviar · ${state.pending}`, tone: 'busy' };
  if (state.conflicts > 0) return { label: `Conflictos · ${state.conflicts}`, tone: 'warn' };
  return { label: 'Al día', tone: 'ok' };
}

const TONES = {
  ok: 'bg-success-soft text-success ring-success/30',
  busy: 'bg-accent-soft text-heading ring-focus/30',
  warn: 'bg-warning-soft text-warning ring-warning/30',
  off: 'bg-mist text-ink ring-line',
  danger: 'bg-danger-soft text-danger ring-danger/30',
} as const;

const ICONS = {
  ok: Wifi,
  busy: CloudUpload,
  warn: TriangleAlert,
  off: CloudOff,
  danger: ShieldX,
} as const;

/** Header chip "Sin conexión / Sincronizando (n) / Al día" (§7.6) → the sync tray. */
export function SyncChip() {
  const offline = useOffline();
  if (!offline.enabled) return null;
  const { label, tone } = chipState({
    online: offline.online,
    source: offline.source,
    syncing: offline.syncing,
    deviceRevoked: offline.deviceRevoked,
    pending: offline.counts.pending,
    conflicts: offline.counts.conflict,
  });
  const Icon = offline.syncing ? RefreshCw : ICONS[tone];
  return (
    <Link
      href={SYNC_HREF}
      aria-label={`Sincronización: ${label}`}
      className={cn(
        'inline-flex min-h-9 pointer-coarse:min-h-11 pointer-coarse:min-w-11 shrink-0 justify-center items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold ring-1',
        TONES[tone],
      )}
    >
      <Icon aria-hidden="true" className={cn('size-4', offline.syncing && 'animate-spin')} />
      <span className="hidden sm:inline">{label}</span>
      {offline.counts.pending > 0 ? (
        <span aria-hidden="true" className="tabular-nums sm:hidden">
          {offline.counts.pending}
        </span>
      ) : null}
    </Link>
  );
}
