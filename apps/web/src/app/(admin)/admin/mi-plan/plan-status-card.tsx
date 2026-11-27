'use client';

import type { SubscriptionStatusDto } from '@alq/shared';
import { KeyRound } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  expiryText,
  PERIOD_LABELS,
  planName,
  STATE_LABELS,
  STATE_TONES,
  TRIAL_END_TEXT,
  trialLimitText,
  trialTimelineText,
  usage,
} from '@/lib/subscription/labels';
import { cn } from '@/lib/utils';

/** F22 · plan, state, expiry and students used (every staff role sees this card). */
export function PlanStatusCard({
  status,
  period,
  canActivate,
  onActivate,
}: {
  status: SubscriptionStatusDto;
  period: keyof typeof PERIOD_LABELS | null;
  canActivate: boolean;
  onActivate: () => void;
}) {
  const use = usage(status);
  const trialText = trialLimitText(status);
  const barTone = status.atLimit ? 'bg-danger' : status.nearLimit ? 'bg-warning' : 'bg-primary';
  return (
    <section
      aria-labelledby="plan-heading"
      className="space-y-5 rounded-xl border border-line bg-surface p-5"
    >
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="plan-heading" className="text-xl font-bold text-heading">
            {status.plan ? `Plan ${planName(status.plan)}` : planName(null)}
          </h2>
          <Badge tone={STATE_TONES[status.state]}>{STATE_LABELS[status.state]}</Badge>
          {period ? <Badge tone="muted">{PERIOD_LABELS[period]}</Badge> : null}
        </div>
        <p className={cn('text-ink', status.state === 'SUSPENDED' && 'font-semibold text-danger')}>
          {expiryText(status)}
        </p>
        {trialText ? (
          // F29: the trial always has the Básico limit (B24), whatever plan comes next.
          <p className="text-sm text-ink">
            <span className="font-semibold text-heading">{trialText}</span> (el tope del plan
            Básico). Al activar tu plan, el límite pasa a ser el del plan, con los mismos datos.
          </p>
        ) : null}
        {status.state === 'TRIAL' ? (
          // F33: the real dates of the power-off and the deletion (B29).
          <p className="text-sm font-medium text-heading" data-testid="trial-timeline">
            {trialTimelineText(status) ?? TRIAL_END_TEXT}
          </p>
        ) : null}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-semibold text-heading">Alumnos</span>
          <span className="text-sm text-ink">{use.text}</span>
        </div>
        {use.percent !== null ? (
          // biome-ignore lint/a11y/useSemanticElements: the native <meter> cannot use the theme tokens (light/dark, F12) in every browser
          <div
            role="meter"
            aria-label={trialText ? 'Alumnos usados de la prueba' : 'Alumnos usados del plan'}
            aria-valuemin={0}
            aria-valuemax={use.limit ?? 0}
            aria-valuenow={Math.min(use.used, use.limit ?? use.used)}
            aria-valuetext={use.text}
            className="h-2.5 overflow-hidden rounded-full bg-mist"
          >
            <div
              className={cn('h-full rounded-full', barTone)}
              style={{ width: `${use.percent}%` }}
            />
          </div>
        ) : null}
        <p className="text-xs text-muted">
          Cuentan los alumnos activos y suspendidos; los retirados y eliminados no ocupan cupo.
        </p>
        {status.atLimit ? (
          <p className="text-sm font-semibold text-danger">
            {trialText
              ? 'Llegaste al límite de la prueba gratis: no se pueden registrar, restaurar ni reactivar alumnos hasta activar el plan Estándar o Ilimitado (ver «Planes») o retirar alumnos.'
              : 'Llegaste al límite: no se pueden registrar, restaurar ni reactivar alumnos hasta mejorar el plan (ver «Planes») o retirar alumnos.'}
          </p>
        ) : status.nearLimit ? (
          <p className="text-sm font-semibold text-warning">
            {trialText
              ? 'Estás cerca del límite de la prueba gratis. Para tener más alumnos, elige el plan Estándar o Ilimitado en «Planes».'
              : 'Estás cerca del límite de tu plan. Puedes mejorarlo cuando quieras en «Planes».'}
          </p>
        ) : null}
      </div>

      {canActivate ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={onActivate}>
            <KeyRound aria-hidden="true" />
            Activar licencia
          </Button>
        </div>
      ) : null}
    </section>
  );
}
