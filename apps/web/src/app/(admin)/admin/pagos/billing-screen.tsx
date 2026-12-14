'use client';

import { can } from '@alq/shared';
import { FilePlus2, HandCoins } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useBillingActions } from '@/components/billing/billing-actions';
import { FilterChips } from '@/components/filter-chips';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useSession } from '@/lib/auth/session-context';
import { enumParam, replaceListParams, useListParams } from '@/lib/layout/list-params';
import { useActiveSite } from '@/lib/site/site-context';
import { ChargesPanel } from './charges-panel';
import { DebtorsPanel } from './debtors-panel';
import { PaymentsPanel } from './payments-panel';

type View = 'charges' | 'payments' | 'debtors';

const VIEWS: readonly { value: View; label: string }[] = [
  { value: 'charges', label: 'Cuotas y cargos' },
  { value: 'payments', label: 'Pagos recibidos' },
  // F39: debtors with "Recordar por WhatsApp" (`billing.remind`, the three admin roles)
  { value: 'debtors', label: 'Deudores' },
];

/** F19 · the view is in the URL too; switching it drops the other panel's filters. */
const VIEW_PARAM = enumParam<View>('ver', ['charges', 'payments', 'debtors'], 'charges');
const LIST = { view: VIEW_PARAM };

/** `/admin/pagos` (B10): charges of the active site, payments and their receipts. */
export function BillingScreen() {
  const me = useSession();
  const canWrite = can(me.role, 'billing', 'write');
  // F16: the only billing action of the GENERAL_ADMIN (B13 `billing.remind`).
  const canRemind = can(me.role, 'billing', 'remind');
  const { site } = useActiveSite();
  const asked = useListParams(LIST).values.view;
  const view: View = asked === 'debtors' && !canRemind ? 'charges' : asked;
  const views = canRemind ? VIEWS : VIEWS.filter((v) => v.value !== 'debtors');
  const setView = (next: View) => replaceListParams({ ver: VIEW_PARAM.format(next) });
  const [notice, setNotice] = useState<ReactNode>(null);
  const actions = useBillingActions(setNotice);

  return (
    <div className="space-y-5">
      <header data-tour="page-header" className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">
            Cuotas y pagos
          </h1>
          <p className="text-muted">
            {site ? `Local ${site.code} · ${site.name}` : 'Todos los locales a tu cargo'}
          </p>
        </div>
        {canWrite ? (
          <div className="flex flex-wrap gap-2">
            <Button
              data-tour="page-action-2"
              variant="secondary"
              onClick={() => actions.charge(null)}
            >
              <FilePlus2 aria-hidden="true" />
              Nuevo cargo
            </Button>
            <Button data-tour="page-action" onClick={() => actions.pay({ student: null })}>
              <HandCoins aria-hidden="true" />
              Registrar pago
            </Button>
          </div>
        ) : null}
      </header>
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      <div data-tour="billing-views" className="w-fit max-w-full">
        <FilterChips legend="Qué ver" options={views} value={view} onChange={setView} />
      </div>
      {view === 'charges' ? (
        <ChargesPanel
          onPay={
            canWrite
              ? (charge) =>
                  actions.pay({
                    student: { ...charge.student, siteId: charge.siteId },
                    chargeId: charge.id,
                  })
              : undefined
          }
          onPlan={canWrite ? actions.plan : undefined}
          onWaive={canWrite ? actions.waive : undefined}
          onReminded={canRemind ? setNotice : undefined}
        />
      ) : view === 'debtors' ? (
        <DebtorsPanel onReminded={setNotice} />
      ) : (
        <PaymentsPanel onVoid={canWrite ? actions.void : undefined} />
      )}
      {canWrite ? actions.dialogs : null}
    </div>
  );
}
