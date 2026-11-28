'use client';

import {
  IGV_PERCENT,
  type LicenseHistoryItemDto,
  limaToday,
  type PlanCatalogEntry,
  type SalesContactDto,
  type ScheduledPriceDto,
  type SubscriptionPlan,
  type SubscriptionStatusDto,
} from '@alq/shared';
import { Check, Copy, Mail, MessageCircle } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SectionTitle } from '@/components/ui/form-section';
import { formatDate, formatDateTime, formatMoney } from '@/lib/format';
import { PERIOD_LABELS, planName } from '@/lib/subscription/labels';
import {
  licenseBadge,
  type PlanMove,
  planMove,
  planPrice,
  upgradeLinks,
} from '@/lib/subscription/upgrade';
import { cn } from '@/lib/utils';

const MOVE_ACTION: Partial<Record<PlanMove, string>> = {
  upgrade: 'Mejorar a',
  hire: 'Contratar',
};

/**
 * F22 · the three plans (display only: the license is the source of truth). Prices with IGV
 * (user review: transparent total). Each plan above the current one has its own request to
 * Gafda by WhatsApp and email; lower plans are changed at renewal. B30: the catalog in force
 * today comes from the signed catalog of Gafda; a published change shows "Desde el …".
 */
export function PlanCatalog({
  catalog,
  scheduled = [],
  current,
  pricesIncludeIgv,
  instanceId,
  sales,
}: {
  catalog: readonly PlanCatalogEntry[];
  /** B30: published price changes that start later. */
  scheduled?: readonly ScheduledPriceDto[];
  current: SubscriptionPlan | null;
  pricesIncludeIgv: boolean;
  instanceId: string;
  /** Upgrade requests (SYSTEM_ADMIN); null hides the buttons. */
  sales: SalesContactDto | null;
}) {
  return (
    <section aria-labelledby="catalog-heading" className="space-y-3">
      <SectionTitle id="catalog-heading">Planes</SectionTitle>
      <ul className="grid gap-3 md:grid-cols-3">
        {catalog.map((entry) => {
          const move = planMove(entry.plan, current);
          const monthly = planPrice(entry.monthlyPrice, pricesIncludeIgv);
          const annual = planPrice(entry.annualPrice, pricesIncludeIgv);
          const action = MOVE_ACTION[move];
          const links =
            sales && action
              ? upgradeLinks(sales, entry, current, instanceId, pricesIncludeIgv)
              : null;
          return (
            <li
              key={entry.plan}
              aria-label={`Plan ${entry.name}`}
              className={cn(
                'flex flex-col gap-2 rounded-xl border bg-surface p-4',
                move === 'current' ? 'border-primary ring-1 ring-primary' : 'border-line',
              )}
            >
              <p className="flex items-center justify-between gap-2">
                <span className="font-bold text-heading">{entry.name}</span>
                {move === 'current' ? <Badge tone="success">Tu plan</Badge> : null}
              </p>
              <p className="text-sm text-ink">
                {entry.studentLimit === null
                  ? 'Alumnos sin límite'
                  : `Hasta ${entry.studentLimit} alumnos`}
              </p>
              <p>
                <span className="text-lg font-bold text-heading">{formatMoney(monthly.total)}</span>
                <span className="text-sm text-muted"> al mes con IGV</span>
              </p>
              {monthly.includesIgv ? null : (
                <p className="text-xs text-muted">
                  {formatMoney(monthly.base)} + IGV ({IGV_PERCENT} %)
                </p>
              )}
              <p className="text-sm text-muted">
                Anual: {formatMoney(annual.total)} con IGV (pagas 10 meses)
              </p>
              {scheduled
                .filter((c) => c.plan === entry.plan)
                .map((c) => (
                  <p key={`${c.period}-${c.validFrom}`} className="text-xs text-ink">
                    Desde el {formatDate(c.validFrom)}:{' '}
                    {formatMoney(planPrice(c.price, pricesIncludeIgv).total)}{' '}
                    {c.period === 'MONTHLY' ? 'al mes' : 'al año'} con IGV
                  </p>
                ))}
              {links && action ? (
                <div className="mt-auto space-y-2 pt-2">
                  {links.whatsappUrl ? (
                    <Button asChild size="sm" block>
                      <a href={links.whatsappUrl} target="_blank" rel="noopener noreferrer">
                        <MessageCircle aria-hidden="true" />
                        {action} {entry.name} por WhatsApp
                      </a>
                    </Button>
                  ) : null}
                  {links.mailtoUrl ? (
                    <Button asChild size="sm" variant="secondary" block>
                      <a href={links.mailtoUrl}>
                        <Mail aria-hidden="true" />
                        {action} {entry.name} por correo
                      </a>
                    </Button>
                  ) : null}
                </div>
              ) : move === 'downgrade' && sales ? (
                <p className="mt-auto pt-2 text-xs text-muted">
                  Para bajar a este plan, pídelo a Acadexy al renovar. Tus datos no se borran.
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted">
        {pricesIncludeIgv
          ? 'Precios con IGV incluido.'
          : `Precios con IGV (${IGV_PERCENT} %) incluido; el comprobante muestra el detalle.`}{' '}
        Acadexy te responde con la licencia del nuevo plan para pegarla en «Activar licencia».
      </p>
    </section>
  );
}

/** Code Gafda needs to issue the license of this installation. */
export function InstanceCode({ instanceId }: { instanceId: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(instanceId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span className="text-muted">Código de esta instalación:</span>
      <code className="rounded bg-mist px-2 py-0.5 font-mono text-heading">{instanceId}</code>
      <Button variant="ghost" size="sm" onClick={copy}>
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {copied ? 'Copiado' : 'Copiar'}
      </Button>
    </div>
  );
}

/**
 * Licenses activated in this installation, newest first (the token is never returned). The
 * newest one is in force: green / amber (≤ 5 days or grace) / red; older ones are expired or
 * were replaced.
 */
export function LicenseHistory({
  licenses,
  status,
}: {
  licenses: readonly LicenseHistoryItemDto[];
  status: SubscriptionStatusDto;
}) {
  const today = limaToday();
  return (
    <section aria-labelledby="licenses-heading" className="space-y-3">
      <SectionTitle id="licenses-heading">Licencias activadas</SectionTitle>
      {licenses.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-5 text-sm text-muted">
          Todavía no se activó ninguna licencia.
        </p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {licenses.map((l, i) => {
            const badge = licenseBadge(l, i === 0, status, today);
            return (
              <li key={l.id} className="space-y-1 p-4 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-heading">Plan {planName(l.plan)}</span>
                  <Badge tone={badge.tone} data-testid="license-badge">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'size-2 rounded-full',
                        badge.tone === 'success' && 'bg-success',
                        badge.tone === 'warning' && 'bg-warning',
                        badge.tone === 'danger' && 'bg-danger',
                        badge.tone === 'muted' && 'bg-muted',
                      )}
                    />
                    {badge.label}
                  </Badge>
                  <Badge tone="muted">{PERIOD_LABELS[l.period]}</Badge>
                  <span className="text-ink">
                    del {formatDate(l.startsAt)} al {formatDate(l.paidUntil)}
                  </span>
                </p>
                <p className="text-muted">
                  {l.studentLimit === null
                    ? 'Sin límite de alumnos'
                    : `Hasta ${l.studentLimit} alumnos`}{' '}
                  · {l.graceDays} días de gracia · activada el {formatDateTime(l.activatedAt)}{' '}
                  {l.activatedBy
                    ? `por ${l.activatedBy.firstName} ${l.activatedBy.lastName}`
                    : 'al iniciar el servidor'}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
