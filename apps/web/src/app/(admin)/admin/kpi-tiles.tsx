import type { DashboardSummary } from '@alq/shared';
import { CalendarCheck, CircleAlert, type LucideIcon, Users, Wallet } from 'lucide-react';
import { formatCount, formatMoney } from '@/lib/format';

interface Tile {
  label: string;
  value: string;
  detail: string;
  Icon: LucideIcon;
  alert?: boolean;
}

function tiles(d: DashboardSummary): Tile[] {
  // B12: `present` and `late` are separate counts; both are attendances of the day.
  const { present, late, expected } = d.attendanceToday;
  const attended = present + late;
  const share = expected > 0 ? Math.round((attended / expected) * 100) : null;
  return [
    {
      label: 'Asistencias de hoy',
      value: formatCount(attended),
      detail:
        expected === 0
          ? 'Hoy no hay clases programadas'
          : `${share}% de ${formatCount(expected)} esperados · ${formatCount(late)} con tardanza`,
      Icon: CalendarCheck,
    },
    {
      label: 'Alumnos activos',
      value: formatCount(d.activeStudents),
      detail: 'Alumnos en estado activo',
      Icon: Users,
    },
    {
      label: 'Alumnos con deuda vencida',
      value: formatCount(d.overdue.students),
      detail: `${formatMoney(d.overdue.amount)} por cobrar`,
      Icon: CircleAlert,
      alert: d.overdue.students > 0,
    },
    {
      label: 'Ingresos del mes',
      value: formatMoney(d.monthIncome.amount),
      detail: `${formatCount(d.monthIncome.payments)} pagos registrados`,
      Icon: Wallet,
    },
  ];
}

/** Headline numbers of the day (stat tiles: a single number does not need a chart). */
export function KpiTiles({ data }: { data: DashboardSummary }) {
  return (
    <ul data-tour="kpis" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {tiles(data).map((tile) => (
        <li key={tile.label} className="rounded-xl border border-line bg-surface p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-muted">
            <tile.Icon
              aria-hidden="true"
              className={tile.alert ? 'size-4 text-warning' : 'size-4 text-accent'}
            />
            {tile.label}
          </p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-heading tabular-nums">
            {tile.value}
          </p>
          <p className="mt-1 text-sm text-muted">{tile.detail}</p>
        </li>
      ))}
    </ul>
  );
}
