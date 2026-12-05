'use client';

import type { DashboardPeriod } from '@alq/shared';
import { useState } from 'react';
import { GettingStarted } from '@/components/onboarding/getting-started';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { ROLE_LABELS } from '@/lib/auth/routes';
import { useSession } from '@/lib/auth/session-context';
import { useDashboard } from '@/lib/dashboard/dashboard-api';
import { formatDate, formatLongDate } from '@/lib/format';
import { useActiveSite } from '@/lib/site/site-context';
import { siteLabel } from '@/lib/site/site-selection';
import { cn } from '@/lib/utils';
import { CoachNotice } from './coach-notice';
import { ConsentNotice } from './consent-notice';
import { OverdueList } from './overdue-list';
import { AttendanceChart } from './panel/attendance-chart';
import { AttendanceHeatmap } from './panel/attendance-heatmap';
import { DueSoonList } from './panel/due-soon-list';
import { IncomeChart } from './panel/income-chart';
import { KpiCards } from './panel/kpi-cards';
import { MovementsChart } from './panel/movements-chart';
import { OccupancyList } from './panel/occupancy-list';
import { PaymentStatus } from './panel/payment-status';
import { PeriodPicker } from './panel/period-picker';

/**
 * Admin home (F2 → F34): greeting, "Primeros pasos", notices, the five KPIs of the chosen period
 * (with their change against the previous one) and the B35 charts, each with "Ver tabla" and an
 * empty state. F34: the smart search moved to the top bar (Ctrl+K, `CommandSearch`).
 * Grid from 1280 px: wide chart (2/3) + its companion list (1/3) per row.
 */
export function Dashboard() {
  const me = useSession();
  const { siteId } = useActiveSite();
  const [period, setPeriod] = useState<DashboardPeriod>('30d');
  const dashboard = useDashboard(period);
  const data = dashboard.data;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">
            Hola, {me.firstName}
          </h1>
          <p className="text-muted">
            {ROLE_LABELS[me.role]} · {siteLabel(me, siteId)}
            {data ? (
              <>
                {' · '}
                <span className="first-letter:uppercase">{formatLongDate(data.date)}</span>
              </>
            ) : null}
          </p>
        </div>
        {me.sites.length > 0 ? (
          <div className="flex flex-col items-start gap-1 sm:items-end">
            <PeriodPicker value={period} onChange={setPeriod} />
            {data && data.period.key === period ? (
              <p className="text-xs text-muted tabular-nums">
                {data.period.from === data.period.to
                  ? `Resumen del ${formatDate(data.period.to)}`
                  : `Del ${formatDate(data.period.from)} al ${formatDate(data.period.to)}`}
              </p>
            ) : null}
          </div>
        ) : null}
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
        <div className="space-y-6">
          <CoachNotice />
          <ConsentNotice />
          {dashboard.isPending ? (
            <div className="flex justify-center py-10 text-heading">
              <Spinner className="size-8" label="Cargando el resumen" />
            </div>
          ) : dashboard.isError && !data ? (
            <Alert tone="error">
              <p>{errorMessage(dashboard.error)}</p>
              <Button variant="secondary" size="sm" onClick={() => dashboard.refetch()}>
                Reintentar
              </Button>
            </Alert>
          ) : data ? (
            <section
              aria-label="Resumen del periodo"
              aria-busy={dashboard.isPlaceholderData}
              className="space-y-4"
            >
              <div
                className={cn('transition-opacity', dashboard.isPlaceholderData && 'opacity-60')}
              >
                <KpiCards data={data} />
              </div>
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                <IncomeChart rows={data.incomeByMonth} className="xl:col-span-2" />
                <PaymentStatus status={data.paymentStatus} />
                <AttendanceChart
                  rows={data.attendanceDaily}
                  today={data.attendanceToday}
                  className="xl:col-span-2"
                />
                <DueSoonList dueSoon={data.dueSoon} />
                <AttendanceHeatmap rows={data.heatmap} className="xl:col-span-2" />
                <OccupancyList rows={data.occupancy} />
                <MovementsChart rows={data.movements} className="xl:col-span-2" />
                <OverdueList items={data.overdueTop} />
              </div>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
