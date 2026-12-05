'use client';

import { type LicenseHistoryItemDto, limaToday, type SubscriptionStatusDto } from '@alq/shared';
import { ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SectionTitle } from '@/components/ui/form-section';
import { formatDate, formatDateTime } from '@/lib/format';
import { PERIOD_LABELS, planName } from '@/lib/subscription/labels';
import { licenseBadge } from '@/lib/subscription/upgrade';
import { cn } from '@/lib/utils';

/** F36 · how many licenses show before "Ver todas". */
export const RECENT_LICENSES = 3;

/**
 * Licenses activated in this installation, newest first (the token is never returned). The
 * newest one is in force: green / amber (≤ 5 days or grace) / red; older ones are expired or
 * were replaced. F36: at the top of the page, the last {@link RECENT_LICENSES} and "Ver todas (n)".
 */
export function LicenseHistory({
  licenses,
  status,
}: {
  licenses: readonly LicenseHistoryItemDto[];
  status: SubscriptionStatusDto;
}) {
  const today = limaToday();
  const [all, setAll] = useState(false);
  const listId = useId();
  const shown = all ? licenses : licenses.slice(0, RECENT_LICENSES);
  return (
    <section data-tour="plan-licenses" aria-labelledby="licenses-heading" className="space-y-3">
      <SectionTitle id="licenses-heading">Licencias activadas</SectionTitle>
      {licenses.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-5 text-sm text-muted">
          Todavía no se activó ninguna licencia.
        </p>
      ) : (
        <ul
          id={listId}
          className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface"
        >
          {shown.map((l, i) => {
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
      {licenses.length > RECENT_LICENSES ? (
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={all}
          aria-controls={listId}
          onClick={() => setAll((v) => !v)}
        >
          <ChevronDown aria-hidden="true" className={cn(all && 'rotate-180')} />
          {all ? 'Ver solo las últimas' : `Ver todas (${licenses.length})`}
        </Button>
      ) : null}
    </section>
  );
}
