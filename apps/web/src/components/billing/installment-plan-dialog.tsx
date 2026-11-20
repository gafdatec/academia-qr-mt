'use client';

import { type ChargeDto, limaToday } from '@alq/shared';
import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useClearInstallments, useSetInstallments } from '@/lib/billing/billing-api';
import {
  checkPlanDraft,
  draftFromCharge,
  newPlanDraft,
  type PlanCheck,
  type PlanDraft,
  planContextOf,
} from '@/lib/billing/installment-plan';
import { chargeTitle } from '@/lib/billing/labels';
import { formatMoney } from '@/lib/format';
import { fullName } from '@/lib/people/labels';
import { InstallmentPlanEditor } from './installment-plan-editor';

/**
 * F15 pago a cuenta (`PUT|DELETE /charges/:id/installments`). `afterPayment` = opened right
 * after a payment that left the charge partly paid ("¿cuándo paga el resto?"); otherwise the
 * admin sets, changes or removes the plan of an open charge.
 */
export function InstallmentPlanDialog({
  target,
  onClose,
  onSaved,
}: {
  target: { charge: ChargeDto; afterPayment: boolean } | null;
  onClose: () => void;
  onSaved: (charge: ChargeDto, removed: boolean) => void;
}) {
  const today = limaToday();
  const set = useSetInstallments();
  const clear = useClearInstallments();
  const [draft, setDraft] = useState<PlanDraft | null>(null);
  const [problem, setProblem] = useState<Extract<PlanCheck, { ok: false }> | null>(null);
  const { reset: resetSet } = set;
  const { reset: resetClear } = clear;

  useEffect(() => {
    if (!target) return;
    const ctx = planContextOf(target.charge, limaToday());
    setDraft(
      target.charge.installments.length > 0 ? draftFromCharge(target.charge) : newPlanDraft(ctx),
    );
    setProblem(null);
    resetSet();
    resetClear();
  }, [target, resetSet, resetClear]);

  const charge = target?.charge ?? null;
  const pending = set.isPending || clear.isPending;
  const hasPlan = (charge?.installments.length ?? 0) > 0;

  const save = () => {
    if (!charge || !draft) return;
    const check = checkPlanDraft(draft, planContextOf(charge, today));
    if (!check.ok) {
      setProblem(check);
      return;
    }
    setProblem(null);
    set.mutate(
      { chargeId: charge.id, plan: check.plan },
      { onSuccess: (saved) => onSaved(saved, false) },
    );
  };

  return (
    <Modal
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={target?.afterPayment ? 'Pago a cuenta: ¿cuándo paga el resto?' : 'Cronograma de pago'}
      description={
        charge ? (
          <>
            {fullName(charge.student)} · {chargeTitle(charge)} · total{' '}
            {formatMoney(charge.netAmount)}, pagado {formatMoney(charge.amountPaid)},{' '}
            <strong>falta {formatMoney(charge.balance)}</strong>.
          </>
        ) : undefined
      }
      size="lg"
      dismissible={!pending}
      footer={
        <>
          {hasPlan && !target?.afterPayment ? (
            <Button
              variant="ghost"
              className="mr-auto"
              disabled={pending}
              onClick={() =>
                charge && clear.mutate(charge.id, { onSuccess: (c) => onSaved(c, true) })
              }
            >
              {clear.isPending ? <Spinner /> : null}
              Quitar cronograma
            </Button>
          ) : null}
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            {target?.afterPayment ? 'Ahora no' : 'Cancelar'}
          </Button>
          <Button disabled={pending || !draft} onClick={save}>
            {set.isPending ? <Spinner /> : null}
            Guardar cronograma
          </Button>
        </>
      }
    >
      {charge && draft ? (
        <div className="space-y-4">
          {set.error || clear.error ? (
            <Alert tone="error">{errorMessage(set.error ?? clear.error)}</Alert>
          ) : null}
          <p className="text-sm text-muted">
            Las partes vencidas cuentan como deuda; las que aún no vencen, no. Los pagos cubren las
            partes en orden.
          </p>
          <InstallmentPlanEditor
            idPrefix="plan"
            ctx={planContextOf(charge, today)}
            value={draft}
            onChange={(next) => {
              setDraft(next);
              if (problem) setProblem(null);
            }}
            error={problem}
          />
        </div>
      ) : null}
    </Modal>
  );
}
