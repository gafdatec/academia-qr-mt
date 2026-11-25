'use client';

import { GettingStarted } from '@/components/onboarding/getting-started';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { ROLE_LABELS } from '@/lib/auth/routes';
import { useSession } from '@/lib/auth/session-context';
import { useDashboard } from '@/lib/dashboard/dashboard-api';
import { formatLongDate } from '@/lib/format';
import { useActiveSite } from '@/lib/site/site-context';
import { siteLabel } from '@/lib/site/site-selection';
import { AttendanceWeekChart } from './attendance-week-chart';
import { CoachNotice } from './coach-notice';
import { ConsentNotice } from './consent-notice';
import { KpiTiles } from './kpi-tiles';
import { OverdueList } from './overdue-list';
import { SmartSearch } from './smart-search';

/**
 * Admin home (F2): smart search first (the most frequent task), then today's numbers.
 * F18: from 1536 px the search and the day's summary sit side by side.
 * F25: "Primeros pasos" under the greeting (B23 checklist of the role).
 */
export function Dashboard() {
  const me = useSession();
  const { siteId } = useActiveSite();
  const dashboard = useDashboard();

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">
          Hola, {me.firstName}
        </h1>
        <p className="text-muted">
          {ROLE_LABELS[me.role]} · {siteLabel(me, siteId)}
          {dashboard.data ? (
            <>
              {' · '}
              <span className="first-letter:uppercase">{formatLongDate(dashboard.data.date)}</span>
            </>
          ) : null}
        </p>
      </header>

      {/* F25: setup checklist of the role (hidden by the user, or when the API has no data). */}
      <GettingStarted />

      {me.sites.length === 0 ? (
        <Alert tone="info">
          <p>
            Todavía no tienes locales asignados. Pide al administrador del sistema que te asigne uno
            para ver alumnos, asistencias y pagos.
          </p>
        </Alert>
      ) : (
        <div className="space-y-6 2xl:grid 2xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] 2xl:items-start 2xl:gap-6 2xl:space-y-0">
          <SmartSearch />
          <div className="space-y-6">
            <CoachNotice />
            <ConsentNotice />
            {dashboard.isPending ? (
              <div className="flex justify-center py-10 text-heading">
                <Spinner className="size-8" label="Cargando el resumen del día" />
              </div>
            ) : dashboard.isError ? (
              <Alert tone="error">
                <p>{errorMessage(dashboard.error)}</p>
                <Button variant="secondary" size="sm" onClick={() => dashboard.refetch()}>
                  Reintentar
                </Button>
              </Alert>
            ) : (
              <section aria-label="Resumen del día" className="space-y-4">
                <KpiTiles data={dashboard.data} />
                <div className="grid gap-4 lg:grid-cols-2">
                  <AttendanceWeekChart week={dashboard.data.week} />
                  <OverdueList items={dashboard.data.overdueTop} />
                </div>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
