'use client';

import { can, limaToday } from '@alq/shared';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { useSession } from '@/lib/auth/session-context';
import { useActiveSite } from '@/lib/site/site-context';
import {
  AttendanceReportCard,
  OverdueReportCard,
  PaymentsReportCard,
  StudentsReportCard,
} from './report-cards';

/**
 * `/admin/reportes` (F11 on B12 `/reports/*`, decision 19): four downloads in Excel or CSV for
 * the active site scope. Staff only (`reports.read`, GENERAL_ADMIN included); each download is
 * an export audited by the API.
 */
export function ReportsScreen() {
  const me = useSession();
  if (!can(me.role, 'reports', 'read')) {
    return (
      <div className="mx-auto max-w-lg space-y-3 rounded-xl border border-line bg-surface p-8 text-center">
        <ShieldAlert aria-hidden="true" className="mx-auto size-10 text-accent" />
        <h1 className="text-xl font-bold text-heading">Sin acceso</h1>
        <p className="text-muted">Los reportes son solo para el personal de la academia.</p>
      </div>
    );
  }
  return <Reports />;
}

function Reports() {
  const { site, sites } = useActiveSite();
  // Fixed for the life of the screen: the dated filters start from this day.
  const today = limaToday();
  const scope = site ? site.name : sites.length > 1 ? 'Todos los locales' : (sites[0]?.name ?? '');
  return (
    <div className="space-y-6">
      <header data-tour="page-header" className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">Reportes</h1>
        <p className="text-muted">
          Descarga los datos en Excel o CSV. Local: <strong className="text-ink">{scope}</strong>{' '}
          (cámbialo con el selector de local).
        </p>
      </header>

      <p
        data-tour="reports-privacy"
        className="flex gap-2 rounded-lg border border-line bg-surface px-3 py-3 text-sm text-muted"
      >
        <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent" />
        <span>
          Los reportes incluyen DNI de menores y celulares de los apoderados: guárdalos en un lugar
          seguro y no los compartas. Cada descarga queda registrada en la auditoría.
        </span>
      </p>

      {/* F19: 2 × 2 on laptops, the four in one row from 1536 px */}
      <div data-tour="reports-cards" className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-4">
        <StudentsReportCard today={today} />
        <AttendanceReportCard today={today} />
        <PaymentsReportCard today={today} />
        <OverdueReportCard today={today} />
      </div>
    </div>
  );
}
