'use client';

import { can, type MeSite } from '@alq/shared';
import { MapPin, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ATTENDANCE_HREF } from '@/lib/attendance/labels';
import { useSession } from '@/lib/auth/session-context';
import { useActiveSite } from '@/lib/site/site-context';
import { Scanner } from './scanner';

/** `/admin/escaner`: QR check-in at ONE site (the API requires `x-site-id`). */
export function ScannerScreen() {
  const me = useSession();
  const { siteId, site, sites, setSiteId } = useActiveSite();
  if (!can(me.role, 'attendance', 'write')) {
    return (
      <div className="mx-auto max-w-lg space-y-3 rounded-xl border border-line bg-surface p-8 text-center">
        <ShieldAlert aria-hidden="true" className="mx-auto size-10 text-accent" />
        <h1 className="text-xl font-bold text-heading">Sin acceso</h1>
        <p className="text-muted">Tu rol solo permite consultar las asistencias.</p>
        <Button asChild variant="secondary">
          <Link href={ATTENDANCE_HREF}>Ver asistencias</Link>
        </Button>
      </div>
    );
  }
  if (siteId === null || !site) return <PickSite sites={sites} onPick={setSiteId} />;
  // A new site starts a fresh scanner (no result or recent list of another site).
  return <Scanner key={siteId} site={site} />;
}

function PickSite({ sites, onPick }: { sites: MeSite[]; onPick: (id: string) => void }) {
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <h1 className="text-2xl font-bold tracking-tight text-heading">Escáner QR</h1>
      <p className="text-muted">Elige el local donde estás tomando la asistencia.</p>
      {sites.length === 0 ? (
        <Alert tone="info">No tienes locales asignados.</Alert>
      ) : (
        <ul className="space-y-2">
          {sites.map((s) => (
            <li key={s.id}>
              <Button
                variant="secondary"
                className="w-full justify-start"
                onClick={() => onPick(s.id)}
              >
                <MapPin aria-hidden="true" />
                {s.code} · {s.name}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
