'use client';

import { can } from '@alq/shared';
import { useState } from 'react';
import { RecordSkeleton } from '@/components/loading/skeletons';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/api/errors';
import { useSession } from '@/lib/auth/session-context';
import {
  useAcademyProfile,
  useLegalAcceptances,
  useSubscriptionDetail,
  useSubscriptionStatus,
} from '@/lib/subscription/subscription-api';
import { isPool } from '@/lib/tenancy/host';
import { AcademyProfileDialog } from './academy-profile-dialog';
import { AcceptLegalDialog } from './accept-legal-dialog';
import { ActivateLicenseDialog } from './activate-license-dialog';
import { AcademyProfileCard } from './contract-cards';
import { LegalCard } from './legal-card';
import { LicenseHistory } from './license-history';
import { InstanceCode, PlanCatalog } from './plan-details';
import { PlanStatusCard } from './plan-status-card';

type Open = 'activate' | 'profile' | 'legal' | null;

/**
 * F22 · "Mi plan" (B17, decisions 33–38). Every staff role sees the plan state; the details
 * (catalog, licenses, billing data) are for SYSTEM_ADMIN and GENERAL_ADMIN; activating a
 * license, editing the billing data and accepting documents only for SYSTEM_ADMIN. Open while
 * the plan is suspended (the API allows these routes). F36: the activated licenses right under
 * the status (last 3 + "Ver todas"), billing data summarized and documents grouped by type.
 */
export function MyPlanScreen() {
  const me = useSession();
  const owner = can(me.role, 'subscription', 'write');
  // F40: in a pool the plan is activated by Acadexy; there are no licenses to paste.
  const licensed = !isPool();
  const reader = can(me.role, 'academy', 'read');
  const status = useSubscriptionStatus();
  const detail = useSubscriptionDetail();
  const profile = useAcademyProfile();
  const acceptances = useLegalAcceptances();
  const [open, setOpen] = useState<Open>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const done = (message: string) => {
    setOpen(null);
    setNotice(message);
  };

  const current = detail.data?.status ?? status.data;
  const failed = status.isError ? status.error : detail.isError ? detail.error : null;
  const loading = !current && !failed;
  const profileData = profile.data?.profile ?? null;
  const period = detail.data?.licenses[0]?.period ?? null;

  return (
    <div className="space-y-6">
      <header data-tour="page-header" className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">Mi plan</h1>
        <p className="text-muted">
          {detail.data
            ? `Servicio de ${detail.data.provider.legalName} · RUC ${detail.data.provider.ruc}`
            : 'Plan del sistema de la academia'}
        </p>
      </header>
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      {loading ? (
        <RecordSkeleton label="Cargando el plan" />
      ) : failed || !current ? (
        <Alert tone="error">
          <p>{errorMessage(failed)}</p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void status.refetch();
              if (reader) void detail.refetch();
            }}
          >
            Reintentar
          </Button>
        </Alert>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start">
          <div className="space-y-6">
            <div data-tour="plan-status">
              <PlanStatusCard
                status={current}
                period={period}
                canActivate={owner && licensed}
                onActivate={() => setOpen('activate')}
              />
            </div>
            {detail.data ? <InstanceCode instanceId={detail.data.instanceId} /> : null}
            {detail.data && licensed ? (
              <LicenseHistory licenses={detail.data.licenses} status={current} />
            ) : null}
            {detail.data ? (
              <div data-tour="plan-catalog">
                <PlanCatalog
                  catalog={detail.data.catalog}
                  scheduled={detail.data.scheduledPrices}
                  current={current.plan}
                  pricesIncludeIgv={detail.data.pricesIncludeIgv}
                  instanceId={detail.data.instanceId}
                  sales={owner ? detail.data.salesContact : null}
                />
              </div>
            ) : null}
            {!reader ? (
              <p className="text-sm text-muted">
                El plan lo gestiona el administrador del sistema de tu academia.
              </p>
            ) : null}
          </div>
          {reader ? (
            <div className="space-y-6">
              {profile.isError ? (
                <Alert tone="error">{errorMessage(profile.error)}</Alert>
              ) : profile.isPending ? null : (
                <AcademyProfileCard
                  profile={profileData}
                  canEdit={owner}
                  onEdit={() => setOpen('profile')}
                />
              )}
              {acceptances.data ? (
                <LegalCard
                  acceptances={acceptances.data}
                  pending={current.legalPending}
                  deadline={current.legalDeadline}
                  onAccept={() => setOpen('legal')}
                />
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      {owner ? (
        <>
          {licensed ? (
            <ActivateLicenseDialog
              open={open === 'activate'}
              profileReady={profileData !== null}
              instanceId={detail.data?.instanceId ?? null}
              onClose={() => setOpen(null)}
              onEditProfile={() => setOpen('profile')}
              onDone={done}
            />
          ) : null}
          <AcademyProfileDialog
            open={open === 'profile'}
            profile={profileData}
            onClose={() => setOpen(null)}
            onSaved={done}
          />
          <AcceptLegalDialog open={open === 'legal'} onClose={() => setOpen(null)} onDone={done} />
        </>
      ) : null}
    </div>
  );
}
