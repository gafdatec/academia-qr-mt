import type { DashboardSummary } from '@alq/shared';
import {
  CalendarCheck,
  CircleAlert,
  type LucideIcon,
  Minus,
  TrendingDown,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import {
  COMPARED_WITH,
  countTrend,
  formatRate,
  moneyTrend,
  rateTrend,
  type Trend,
} from '@/lib/dashboard/panel-data';
import { formatCount, formatMoney } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Card {
  label: string;
  value: string;
  Icon: LucideIcon;
  /** Against the previous period; null when it cannot be compared. */
  trend: Trend | null;
  /** Shown instead of the trend (snapshot KPIs or nothing to compare). */
  detail?: string;
  alert?: boolean;
}

function cards(d: DashboardSummary): Card[] {
  const { kpis } = d;
  const rate = rateTrend(kpis.attendanceRate.value, kpis.attendanceRate.previous);
  return [
    {
      label: 'Alumnos activos',
      value: formatCount(kpis.students.value),
      Icon: Users,
      trend: countTrend(kpis.students.value, kpis.students.previous),
    },
    {
      label: 'Asistencia',
      value: formatRate(kpis.attendanceRate.value),
      Icon: CalendarCheck,
      trend: rate,
      detail:
        kpis.attendanceRate.value === null
          ? 'Sin clases en el periodo'
          : rate
            ? undefined
            : 'Sin clases en el periodo anterior',
    },
    {
      label: 'Ingresos',
      value: formatMoney(kpis.income.value),
      Icon: Wallet,
      trend: moneyTrend(kpis.income.value, kpis.income.previous),
    },
    {
      label: 'Nuevos alumnos',
      value: formatCount(kpis.newStudents.value),
      Icon: UserPlus,
      trend: countTrend(kpis.newStudents.value, kpis.newStudents.previous),
    },
    {
      label: 'Deuda vencida',
      value: formatMoney(kpis.overdue.value),
      Icon: CircleAlert,
      trend: null,
      detail:
        kpis.overdue.students === 0
          ? 'Nadie tiene cuotas vencidas'
          : `${formatCount(kpis.overdue.students)} ${kpis.overdue.students === 1 ? 'alumno' : 'alumnos'} · al día de hoy`,
      alert: kpis.overdue.students > 0,
    },
  ];
}

const TREND_ICON = { up: TrendingUp, down: TrendingDown, flat: Minus } as const;
/** All four compared KPIs are "higher is better": up = success, down = danger. */
const TREND_TONE = {
  up: 'bg-success-soft text-success',
  down: 'bg-danger-soft text-danger',
  flat: 'bg-mist text-muted',
} as const;

/** F34 · the five headline numbers of the period, each with its change against the previous one. */
export function KpiCards({ data }: { data: DashboardSummary }) {
  const compared = COMPARED_WITH[data.period.key];
  return (
    <ul
      data-tour="kpis"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
    >
      {cards(data).map((card) => {
        const TrendIcon = card.trend ? TREND_ICON[card.trend.direction] : null;
        return (
          <li key={card.label} className="rounded-xl border border-line bg-surface p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-muted">
              <card.Icon
                aria-hidden="true"
                className={card.alert ? 'size-4 text-warning' : 'size-4 text-accent'}
              />
              {card.label}
            </p>
            <p className="mt-2 text-3xl font-bold tracking-tight text-heading tabular-nums xl:text-2xl 2xl:text-3xl">
              {card.value}
            </p>
            {card.trend && TrendIcon ? (
              <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold tabular-nums',
                    TREND_TONE[card.trend.direction],
                  )}
                >
                  <TrendIcon aria-hidden="true" className="size-3.5" />
                  <span aria-hidden="true">{card.trend.text}</span>
                  <span className="sr-only">{card.trend.spoken}</span>
                </span>
                <span className="text-muted">{compared}</span>
              </p>
            ) : (
              <p className="mt-2 text-sm text-muted">{card.detail}</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
