import { CloudOff, QrCode, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { SCANNER_HREF } from '@/lib/attendance/labels';
import { SYNC_HREF } from './sync-chip';

/** Offline session: every screen but the scanner and the sync tray needs the server. */
export function OfflineOnlyNotice() {
  return (
    <div className="mx-auto max-w-lg space-y-4 rounded-xl border border-line bg-surface p-8 text-center">
      <CloudOff aria-hidden="true" className="mx-auto size-10 text-accent" />
      <h1 className="text-xl font-bold text-heading">Esta pantalla necesita Internet</h1>
      <p className="text-muted">
        Sin conexión puedes seguir tomando la asistencia. Las lecturas se guardan en este celular y
        se envían solas cuando vuelva la conexión.
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button asChild>
          <Link href={SCANNER_HREF}>
            <QrCode aria-hidden="true" />
            Ir al escáner
          </Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href={SYNC_HREF}>
            <RefreshCw aria-hidden="true" />
            Sincronización
          </Link>
        </Button>
      </div>
    </div>
  );
}

/** Thin banner on top of the offline-capable screens while the session is the phone's copy. */
export function OfflineSessionBanner() {
  return (
    <p
      role="status"
      className="flex items-center justify-center on-brand gap-2 bg-brand-900 px-3 py-1.5 text-center text-xs font-semibold text-white"
    >
      <CloudOff aria-hidden="true" className="size-4 shrink-0" />
      Sin conexión: usando la sesión guardada en este celular.
    </p>
  );
}
