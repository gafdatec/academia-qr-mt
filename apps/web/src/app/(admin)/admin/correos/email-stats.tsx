'use client';

import type { EmailStatsDto } from '@alq/shared';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import type { useEmailStats } from '@/lib/email-outbox/email-outbox-api';
import { providerLabel, TEMPLATE_LABELS } from '@/lib/email-outbox/labels';
import { formatCount } from '@/lib/format';

/** Sends of today and this month (Lima), queue, failures, provider and enabled emails. */
export function StatsPanel({
  stats,
  onShowFailed,
}: {
  stats: ReturnType<typeof useEmailStats>;
  onShowFailed: () => void;
}) {
  if (stats.isPending) {
    return (
      <div className="flex justify-center py-6 text-heading">
        <Spinner className="size-6" label="Cargando resumen de correos" />
      </div>
    );
  }
  if (stats.isError) {
    return (
      <Alert tone="error">
        <p>{errorMessage(stats.error)}</p>
        <Button variant="secondary" size="sm" onClick={() => stats.refetch()}>
          Reintentar
        </Button>
      </Alert>
    );
  }
  const s: EmailStatsDto = stats.data;
  const tiles: { label: string; value: number; hint?: string }[] = [
    { label: 'Enviados hoy', value: s.sentToday },
    {
      label: 'Enviados este mes',
      value: s.sentThisMonth,
      hint: s.monthlyQuota === null ? undefined : `De ${formatCount(s.monthlyQuota)} de tu plan`,
    },
    { label: 'En cola', value: s.pending, hint: 'Pendientes y enviándose' },
  ];
  return (
    <section aria-label="Resumen de correos" className="space-y-3">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-xl border border-line bg-surface p-4">
            <dt className="text-sm text-muted">{t.label}</dt>
            <dd className="text-2xl font-bold text-heading">{formatCount(t.value)}</dd>
            {t.hint ? <dd className="text-xs text-muted">{t.hint}</dd> : null}
          </div>
        ))}
        <div
          className={
            s.failed > 0
              ? 'rounded-xl border border-danger/40 bg-danger-soft p-4'
              : 'rounded-xl border border-line bg-surface p-4'
          }
        >
          <dt className="text-sm text-muted">Fallidos</dt>
          <dd
            className={
              s.failed > 0 ? 'text-2xl font-bold text-danger' : 'text-2xl font-bold text-heading'
            }
          >
            {formatCount(s.failed)}
          </dd>
          {s.failed > 0 ? (
            <dd>
              <Button variant="link" size="sm" className="h-auto p-0" onClick={onShowFailed}>
                Ver fallidos
              </Button>
            </dd>
          ) : null}
        </div>
      </dl>
      <div className="space-y-1 rounded-xl border border-line bg-surface p-4 text-sm">
        <p>
          <span className="text-muted">Proveedor: </span>
          <strong className="font-semibold text-ink">{providerLabel(s.provider)}</strong>
        </p>
        <p>
          <span className="text-muted">Correos activados: </span>
          {s.enabledTemplates.length === 0 ? (
            <strong className="font-semibold text-ink">ninguno</strong>
          ) : (
            <strong className="font-semibold text-ink">
              {s.enabledTemplates.map((t) => TEMPLATE_LABELS[t] ?? t).join(', ')}
            </strong>
          )}
        </p>
        <p className="text-muted">
          Los demás avisos (recibos, recordatorios, clases canceladas) solo se ven en la campana de
          notificaciones.{' '}
          {s.monthlyQuota === null
            ? 'Si los envíos del día o del mes se acercan al límite del plan del proveedor de correo, conviene subir de plan.'
            : 'Si se agotan los correos del mes, los avisos a las familias quedan solo en el portal hasta el mes siguiente. Los correos para recuperar la contraseña siempre salen.'}
        </p>
      </div>
    </section>
  );
}
