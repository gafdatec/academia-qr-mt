import type { DashboardSummary } from '@alq/shared';
import { CircleAlert, CircleCheck, Clock, type LucideIcon, Wallet } from 'lucide-react';
import { paymentTotal, shares } from '@/lib/dashboard/panel-data';
import { formatCount } from '@/lib/format';
import { ChartCard, DataTable, EmptyState } from './chart-card';

interface Slice {
  key: keyof DashboardSummary['paymentStatus'];
  label: string;
  hint: string;
  color: string;
  Icon: LucideIcon;
  iconClass: string;
}

/** Status colors (reserved for state) always with an icon and a label, never color alone. */
const SLICES: Slice[] = [
  {
    key: 'upToDate',
    label: 'Al día',
    hint: 'Sin cuotas pendientes vencidas ni por vencer',
    color: 'var(--color-success-solid)',
    Icon: CircleCheck,
    iconClass: 'text-success',
  },
  {
    key: 'dueSoon',
    label: 'Por vencer',
    hint: 'Una cuota vence en los próximos 7 días',
    color: 'var(--color-warning-solid)',
    Icon: Clock,
    iconClass: 'text-warning',
  },
  {
    key: 'overdue',
    label: 'Vencido',
    hint: 'Deuda vencida (solo aviso: nunca bloquea la asistencia)',
    color: 'var(--color-danger-solid)',
    Icon: CircleAlert,
    iconClass: 'text-danger',
  },
];

/** Students by payment status: one segmented bar (2 px gaps) and a labeled list. */
export function PaymentStatus({
  status,
  className,
}: {
  status: DashboardSummary['paymentStatus'];
  className?: string;
}) {
  const total = paymentTotal(status);
  const percents = shares(SLICES.map((slice) => status[slice.key]));
  return (
    <ChartCard
      className={className}
      title="Estado de pagos"
      subtitle={`${formatCount(total)} ${total === 1 ? 'alumno activo' : 'alumnos activos'} hoy`}
      empty={
        total === 0 ? (
          <EmptyState Icon={Wallet} title="Sin alumnos activos">
            Matricula alumnos para ver quiénes están al día, por vencer o con deuda.
          </EmptyState>
        ) : undefined
      }
      table={
        <DataTable
          caption="Alumnos por estado de pago"
          rows={SLICES.map((slice, index) => ({ slice, percent: percents[index] ?? 0 }))}
          rowKey={({ slice }) => slice.key}
          columns={[
            { header: 'Estado', cell: ({ slice }) => slice.label },
            {
              header: 'Alumnos',
              cell: ({ slice }) => formatCount(status[slice.key]),
              numeric: true,
            },
            { header: '%', cell: ({ percent }) => `${percent} %`, numeric: true },
          ]}
        />
      }
    >
      <div aria-hidden="true" className="flex h-4 gap-0.5 overflow-hidden rounded">
        {SLICES.map((slice) =>
          status[slice.key] > 0 ? (
            <div
              key={slice.key}
              className="h-full first:rounded-l last:rounded-r"
              style={{ background: slice.color, flexGrow: status[slice.key], flexBasis: 0 }}
            />
          ) : null,
        )}
      </div>
      <ul className="mt-4 space-y-3">
        {SLICES.map((slice, index) => (
          <li key={slice.key} className="flex items-start gap-3">
            <slice.Icon
              aria-hidden="true"
              className={`mt-0.5 size-5 shrink-0 ${slice.iconClass}`}
            />
            <div className="min-w-0 flex-1">
              <p className="flex items-baseline justify-between gap-3">
                <span className="font-semibold text-heading">{slice.label}</span>
                <span className="font-semibold text-heading tabular-nums">
                  {formatCount(status[slice.key])}
                  <span className="ml-1.5 text-sm font-normal text-muted">{percents[index]} %</span>
                </span>
              </p>
              <p className="text-sm text-muted">{slice.hint}</p>
            </div>
          </li>
        ))}
      </ul>
    </ChartCard>
  );
}
