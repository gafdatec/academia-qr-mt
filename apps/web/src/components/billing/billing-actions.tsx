'use client';

import type { ChargeDto, PaymentDto } from '@alq/shared';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { fetchCharge, useVoidPayment, useWaiveCharge } from '@/lib/billing/billing-api';
import { needsPlanPrompt } from '@/lib/billing/installment-plan';
import { chargeTitle, receiptHref } from '@/lib/billing/labels';
import { formatMoney } from '@/lib/format';
import { formatCalendarDate, fullName } from '@/lib/people/labels';
import { ChargeDialog } from './charge-dialog';
import { InstallmentPlanDialog } from './installment-plan-dialog';
import { PaymentDialog, type PaymentDone, type PaymentTarget } from './payment-dialog';
import { ReasonDialog } from './reason-dialog';
import type { PickedStudent } from './student-picker';

/** Success line after a payment, with the link to its receipt. */
export function paymentNotice(done: PaymentDone): ReactNode {
  if (done.kind === 'offline') {
    return (
      <>
        Cobro de {done.studentName} guardado sin conexión ({done.provisionalNumber}). Se enviará
        cuando vuelva la conexión; revísalo en Sincronización.
      </>
    );
  }
  const { payment, replayed } = done.result;
  return (
    <>
      {replayed
        ? 'Este pago ya estaba registrado'
        : `Se registró el pago de ${formatMoney(payment.amount)}`}{' '}
      de {fullName(payment.student)} · recibo N.º {payment.receiptNumber}.{' '}
      <Link href={receiptHref(payment.id)} className="font-semibold underline">
        Ver e imprimir recibo
      </Link>
    </>
  );
}

/**
 * F15: after an online payment, the first charge it left partly paid and without a plan (the
 * pago a cuenta case). null when nothing is left or the lookup fails (the plan can still be set
 * from the charge row).
 */
export async function chargeToPlanAfter(done: PaymentDone): Promise<ChargeDto | null> {
  if (done.kind !== 'online' || done.result.replayed) return null;
  for (const allocation of done.result.payment.allocations) {
    try {
      const charge = await fetchCharge(allocation.chargeId);
      if (needsPlanPrompt(charge)) return charge;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * The money dialogs of a screen (register payment, manual charge, waive, void) and the functions
 * that open them. Used by `/admin/pagos` and the student record.
 */
export function useBillingActions(onNotice: (message: ReactNode) => void) {
  const [paying, setPaying] = useState<PaymentTarget | null>(null);
  const [charging, setCharging] = useState<{ student: PickedStudent | null } | null>(null);
  const [waiving, setWaiving] = useState<ChargeDto | null>(null);
  const [voiding, setVoiding] = useState<PaymentDto | null>(null);
  const [planning, setPlanning] = useState<{ charge: ChargeDto; afterPayment: boolean } | null>(
    null,
  );
  const waive = useWaiveCharge();
  const voidPayment = useVoidPayment();

  const dialogs = (
    <>
      <PaymentDialog
        target={paying}
        onClose={() => setPaying(null)}
        onDone={(done) => {
          setPaying(null);
          onNotice(paymentNotice(done));
          void chargeToPlanAfter(done).then((charge) => {
            if (charge) setPlanning({ charge, afterPayment: true });
          });
        }}
      />
      <InstallmentPlanDialog
        target={planning}
        onClose={() => setPlanning(null)}
        onSaved={(charge, removed) => {
          setPlanning(null);
          onNotice(
            removed
              ? `Se quitó el cronograma de "${chargeTitle(charge)}": vence otra vez el ${formatCalendarDate(charge.dueDate)}.`
              : `Cronograma guardado para "${chargeTitle(charge)}" de ${fullName(charge.student)}${charge.nextDueDate ? `: próxima fecha ${formatCalendarDate(charge.nextDueDate)}` : ''}.`,
          );
        }}
      />
      <ChargeDialog
        open={charging !== null}
        student={charging?.student ?? null}
        onClose={() => setCharging(null)}
        onSaved={(charge) => {
          setCharging(null);
          onNotice(
            `Se creó el cargo "${charge.description}" por ${formatMoney(charge.netAmount)} a ${fullName(charge.student)}.`,
          );
        }}
      />
      <ReasonDialog
        open={waiving !== null}
        title="Exonerar cuota"
        confirmLabel="Exonerar"
        hint="Queda en la auditoría. Ejemplo: beca del mes por campeonato."
        pending={waive.isPending}
        error={waive.error}
        onClose={() => setWaiving(null)}
        onConfirm={(reason) => {
          if (!waiving) return;
          waive.mutate(
            { chargeId: waiving.id, reason },
            {
              onSuccess: (charge) => {
                setWaiving(null);
                onNotice(`Se exoneró "${chargeTitle(charge)}" de ${fullName(charge.student)}.`);
              },
            },
          );
        }}
      >
        {waiving ? (
          <p>
            {fullName(waiving.student)} ya no deberá los {formatMoney(waiving.balance)} que faltan
            de <strong>{chargeTitle(waiving)}</strong>. Lo que ya pagó se conserva.
          </p>
        ) : null}
      </ReasonDialog>
      <ReasonDialog
        open={voiding !== null}
        title="Anular pago"
        confirmLabel="Anular pago"
        hint="Queda en la auditoría. Ejemplo: Yape rechazado por el banco."
        pending={voidPayment.isPending}
        error={voidPayment.error}
        onClose={() => setVoiding(null)}
        onConfirm={(reason) => {
          if (!voiding) return;
          voidPayment.mutate(
            { paymentId: voiding.id, reason },
            {
              onSuccess: ({ payment }) => {
                setVoiding(null);
                onNotice(
                  `Se anuló el recibo N.º ${payment.receiptNumber}. Sus cuotas volvieron a quedar pendientes.`,
                );
              },
            },
          );
        }}
      >
        {voiding ? (
          <p>
            El recibo N.º {voiding.receiptNumber} de {fullName(voiding.student)} por{' '}
            {formatMoney(voiding.amount)} quedará anulado y las cuotas que pagaba volverán a estar
            pendientes. No se puede deshacer.
          </p>
        ) : null}
      </ReasonDialog>
    </>
  );

  return {
    dialogs,
    pay: (target: PaymentTarget) => setPaying(target),
    charge: (student: PickedStudent | null) => setCharging({ student }),
    plan: (charge: ChargeDto) => setPlanning({ charge, afterPayment: false }),
    waive: (charge: ChargeDto) => {
      waive.reset();
      setWaiving(charge);
    },
    void: (payment: PaymentDto) => {
      voidPayment.reset();
      setVoiding(payment);
    },
  };
}
