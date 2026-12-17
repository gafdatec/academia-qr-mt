'use client';

import { can, type MeResponse, type SubscriptionStatusDto } from '@alq/shared';
import { CircleAlert, Info, Lock, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { OnboardingLayer } from '@/components/onboarding/onboarding-layer';
import { Button } from '@/components/ui/button';
import { formatDate } from '@/lib/format';
import { isNavItemActive } from '@/lib/navigation/admin-nav';
import {
  MY_PLAN_HREF,
  reasonText,
  type SubscriptionNotice,
  subscriptionNotice,
  trialDeletionText,
} from '@/lib/subscription/labels';
import { useSubscriptionStatus } from '@/lib/subscription/subscription-api';
import { isPool } from '@/lib/tenancy/host';
import { cn } from '@/lib/utils';
import { LegalUpdateDialog } from './legal-update-dialog';

/**
 * F22 · plan state in the admin shell (B17). While SUSPENDED the staff only reach "Mi plan"
 * (the API answers 402 everywhere else): any other screen shows the notice. Otherwise one
 * line on top of the screen when something needs attention. Without a status (loading, error,
 * offline session) nothing changes: the API still enforces the plan.
 * F23: the SYSTEM_ADMIN gets the mandatory legal dialog while documents are pending.
 * F25: the onboarding layer lives here, so a suspended plan never shows guides; it waits while
 * the plan status loads and while the legal dialog is open (the legal decision comes first).
 */
export function SubscriptionGate({
  me,
  enabled,
  children,
}: {
  me: MeResponse;
  enabled: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const status = useSubscriptionStatus(enabled);
  const data = enabled ? status.data : undefined;
  // F23: same place in both branches, so "Revisar después" survives the suspended screen.
  const legal =
    data?.legalPending && can(me.role, 'legal', 'write') ? (
      <LegalUpdateDialog status={data} />
    ) : null;
  if (data?.state === 'SUSPENDED' && !isNavItemActive(pathname, MY_PLAN_HREF)) {
    return (
      <>
        {legal}
        <SuspendedNotice me={me} status={data} />
      </>
    );
  }
  const notice = data ? subscriptionNotice(data, me.role) : null;
  return (
    <>
      {legal}
      {enabled ? <OnboardingLayer paused={status.isPending || legal !== null} /> : null}
      {notice ? <SubscriptionBanner notice={notice} /> : null}
      {children}
    </>
  );
}

const BANNER = {
  info: { box: 'border-focus/30 bg-accent-soft text-heading', Icon: Info },
  warning: { box: 'border-warning/30 bg-warning-soft text-warning', Icon: TriangleAlert },
  danger: { box: 'border-danger/30 bg-danger-soft text-danger', Icon: CircleAlert },
} as const;

export function SubscriptionBanner({ notice }: { notice: SubscriptionNotice }) {
  const { box, Icon } = BANNER[notice.tone];
  return (
    <div
      role="status"
      data-testid="subscription-banner"
      className={cn(
        'mb-5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-sm',
        box,
      )}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <p className="min-w-0 flex-1 font-medium">{notice.text}</p>
      {notice.action ? (
        <Link
          href={MY_PLAN_HREF}
          className="inline-flex min-h-9 items-center font-semibold underline underline-offset-4 pointer-coarse:min-h-11"
        >
          {notice.action}
        </Link>
      ) : null}
    </div>
  );
}

/** Staff while the plan is suspended. Data is intact; the family portal keeps working. */
export function SuspendedNotice({ me, status }: { me: MeResponse; status: SubscriptionStatusDto }) {
  const owner = can(me.role, 'subscription', 'write');
  const reason = status.reason ? reasonText(status.reason) : null;
  const deletion = trialDeletionText(status);
  return (
    <div className="mx-auto max-w-xl space-y-4 rounded-xl border border-line bg-surface p-8 text-center">
      <Lock aria-hidden="true" className="mx-auto size-10 text-danger" />
      <h1 className="text-xl font-bold text-heading">El servicio está suspendido</h1>
      {reason ? <p className="text-ink">{reason}</p> : null}
      {deletion ? <p className="font-semibold text-danger">{deletion}</p> : null}
      <p className="text-muted">
        El acceso del personal terminó el {formatDate(status.accessUntil)}.{' '}
        {deletion && !isPool()
          ? // F33 (B29): an unpaid trial is powered off on this day; data kept until the deletion.
            'Hoy se apaga el sistema: ni el personal ni las familias podrán ingresar. Los datos se guardan hasta esa fecha y, si se contrata un plan antes, el sistema vuelve con todos ellos.'
          : 'Los datos de la academia están guardados y el portal de las familias sigue funcionando.'}{' '}
        {status.reason === 'LEGAL_ACCEPTANCE'
          ? 'Todo vuelve apenas se acepten los documentos.'
          : isPool()
            ? 'Todo vuelve apenas se confirme el pago.'
            : 'Todo vuelve apenas se active la licencia.'}
      </p>
      {owner ? (
        <Button asChild>
          <Link href={MY_PLAN_HREF}>Ir a Mi plan</Link>
        </Button>
      ) : (
        <p className="font-semibold text-heading">
          Avisa al administrador del sistema de tu academia para que lo reactive.
        </p>
      )}
    </div>
  );
}
