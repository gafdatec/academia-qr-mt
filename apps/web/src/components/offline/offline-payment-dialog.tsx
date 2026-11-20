'use client';

import { type AttendancePersonRef, PAYMENT_METHODS, type PaymentMethodName } from '@alq/shared';
import { Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { Receipt, type ReceiptData } from '@/components/billing/receipt';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { METHOD_LABELS } from '@/lib/billing/labels';
import { moneyField } from '@/lib/catalog/fee-plan-form';
import { formatMoney } from '@/lib/format';
import { capturePaymentOffline } from '@/lib/offline/capture-payment';
import type { RosterRecord } from '@/lib/offline/db';
import { fullName } from '@/lib/people/labels';
import { optionalTextField } from '@/lib/validation/fields';
import { RosterStudentSearch } from './roster-student-search';

export interface OfflinePaymentTarget {
  /** Preselected student (debt alert of a reading); absent = search the copy. */
  student?: AttendancePersonRef;
}

/** Same rules as the API (`OfflinePaymentCommandSchema`). */
export const offlinePaymentSchema = z.object({
  amount: moneyField('el monto'),
  method: z.enum(PAYMENT_METHODS),
  operationNumber: optionalTextField(1, 60),
  notes: optionalTextField(1, 500),
});

/**
 * Payment without a connection (decision F8): amount, method and operation number only. The
 * server applies it to the oldest open charges when the queue is sent and assigns the definitive
 * receipt number; the phone shows a provisional receipt (P-<device>-<n>) meanwhile.
 */
export function OfflinePaymentDialog({
  target,
  userId,
  siteId,
  site,
  roster,
  onClose,
  onDone,
}: {
  target: OfflinePaymentTarget | null;
  userId: string;
  siteId: string;
  site: { code: string; name: string };
  roster: RosterRecord | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [chosen, setChosen] = useState<AttendancePersonRef | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethodName>('CASH');
  const [operation, setOperation] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  useEffect(() => {
    if (!target) return;
    setChosen(target.student ?? null);
    setAmount('');
    setMethod('CASH');
    setOperation('');
    setNotes('');
    setErrors({});
    setFailure(null);
    setReceipt(null);
  }, [target]);

  const debt = chosen ? roster?.debts.find((d) => d.studentId === chosen.id) : undefined;

  const submit = async () => {
    const parsed = offlinePaymentSchema.safeParse({
      amount,
      method,
      operationNumber: operation,
      notes,
    });
    if (!parsed.success || !chosen) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error?.issues ?? []) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setSaving(true);
    const out = await capturePaymentOffline({ userId, siteId, student: chosen, ...parsed.data });
    setSaving(false);
    if (out.kind !== 'stored') {
      setFailure(
        out.kind === 'revoked'
          ? 'Este celular fue bloqueado: no puede guardar cobros sin conexión.'
          : 'Este navegador no permite guardar datos sin conexión.',
      );
      return;
    }
    setReceipt({
      number: out.provisionalNumber,
      provisional: true,
      site,
      student: chosen,
      paidAt: out.capturedAt,
      amount: parsed.data.amount,
      method: parsed.data.method,
      operationNumber: parsed.data.operationNumber,
      lines: [],
      unallocated: null,
      registeredBy: null,
      voided: null,
      provisionalNumber: null,
    });
  };

  const finish = () => {
    if (receipt) {
      onDone(
        `Cobro de ${fullName(receipt.student)} por ${formatMoney(receipt.amount)} guardado (${receipt.number}). Se enviará cuando vuelva la conexión.`,
      );
    } else onClose();
  };

  return (
    <Modal
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) finish();
      }}
      title={receipt ? 'Recibo provisional' : 'Cobro sin conexión'}
      description={
        receipt
          ? 'Muéstralo o imprímelo. El número definitivo se asigna al sincronizar.'
          : 'Se guarda en este celular; el servidor lo aplica a las cuotas más antiguas al sincronizar.'
      }
      size="sm"
      dismissible={!saving}
      footer={
        receipt ? (
          <>
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer aria-hidden="true" />
              Imprimir
            </Button>
            <Button onClick={finish}>Listo</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" disabled={saving} onClick={onClose}>
              Cancelar
            </Button>
            <Button disabled={saving || !chosen} onClick={() => void submit()}>
              Guardar cobro
            </Button>
          </>
        )
      }
    >
      {receipt ? (
        <Receipt data={receipt} className="border-0 p-0" />
      ) : (
        <div className="space-y-4">
          {failure ? <Alert tone="error">{failure}</Alert> : null}
          {chosen ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2">
              <span className="min-w-0 truncate font-semibold text-heading">
                {fullName(chosen)}
              </span>
              {target?.student ? null : (
                <Button size="sm" variant="ghost" onClick={() => setChosen(null)}>
                  Cambiar
                </Button>
              )}
            </div>
          ) : (
            <RosterStudentSearch id="offline-pay-search" roster={roster} onPick={setChosen} />
          )}
          {chosen ? (
            <>
              {debt && debt.overdueCharges > 0 ? (
                <p className="text-sm text-warning">
                  Según la última copia debe {formatMoney(debt.overdueAmount)} vencido.
                </p>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id="offline-pay-amount"
                  label="Monto recibido (S/)"
                  error={errors.amount}
                >
                  {(c) => (
                    <Input
                      {...c}
                      value={amount}
                      inputMode="decimal"
                      maxLength={9}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                  )}
                </FormField>
                <FormField id="offline-pay-method" label="Método" error={errors.method}>
                  {(c) => (
                    <Select
                      {...c}
                      value={method}
                      onChange={(e) => setMethod(e.target.value as PaymentMethodName)}
                    >
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {METHOD_LABELS[m]}
                        </option>
                      ))}
                    </Select>
                  )}
                </FormField>
              </div>
              <FormField
                id="offline-pay-operation"
                label="N.º de operación"
                optional
                error={errors.operationNumber}
              >
                {(c) => (
                  <Input
                    {...c}
                    value={operation}
                    maxLength={60}
                    autoComplete="off"
                    onChange={(e) => setOperation(e.target.value)}
                  />
                )}
              </FormField>
              <FormField id="offline-pay-notes" label="Nota interna" optional error={errors.notes}>
                {(c) => (
                  <Input
                    {...c}
                    value={notes}
                    maxLength={500}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                )}
              </FormField>
            </>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
