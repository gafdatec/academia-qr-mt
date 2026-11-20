'use client';

import { limaToday, PAYMENT_METHODS, type PaymentResultDto } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { CloudOff } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type Path, useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage, isApiError } from '@/lib/api/errors';
import { uuidv7 } from '@/lib/attendance/client-ref';
import { useSession } from '@/lib/auth/session-context';
import { useCreatePayment, useStudentAccount } from '@/lib/billing/billing-api';
import { ACCOUNT_STATUS_LABELS, METHOD_LABELS } from '@/lib/billing/labels';
import {
  earliestPaidOn,
  newPaymentFormValues,
  type PaymentFormData,
  type PaymentFormInput,
  paymentFormSchema,
  suggestedAmount,
  toPaymentPayload,
} from '@/lib/billing/payment-form';
import { formatMoney } from '@/lib/format';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';
import { capturePaymentOffline } from '@/lib/offline/capture-payment';
import { useOffline } from '@/lib/offline/offline-context';
import { fullName } from '@/lib/people/labels';
import { PaymentAllocation } from './payment-allocation';
import { type PickedStudent, StudentPicker } from './student-picker';

export interface PaymentTarget {
  /** null = search the student first (button of /admin/pagos). */
  student: PickedStudent | null;
  /** Preselected open charge ("Cobrar" on a charge row). */
  chargeId?: string;
}

export type PaymentDone =
  | { kind: 'online'; result: PaymentResultDto }
  | { kind: 'offline'; provisionalNumber: string; studentName: string };

const FIELDS = Object.keys(newPaymentFormValues('2000-01-01')) as Path<PaymentFormInput>[];

/**
 * `POST /payments` (B10). The clientRef is created when the dialog opens and kept for retries:
 * a request cut by the network can be sent again (or queued offline) without charging twice.
 */
export function PaymentDialog({
  target,
  onClose,
  onDone,
}: {
  target: PaymentTarget | null;
  onClose: () => void;
  onDone: (done: PaymentDone) => void;
}) {
  const me = useSession();
  const offline = useOffline();
  const today = limaToday();
  const schema = useMemo(() => paymentFormSchema(today), [today]);
  const [student, setStudent] = useState<PickedStudent | null>(null);
  const [savingOffline, setSavingOffline] = useState(false);
  const [offlineError, setOfflineError] = useState<string | null>(null);
  const clientRef = useRef(uuidv7());
  const account = useStudentAccount(student?.id ?? null);
  const create = useCreatePayment();
  const form = useForm<PaymentFormInput, unknown, PaymentFormData>({
    resolver: zodResolver(schema),
    defaultValues: newPaymentFormValues(today),
  });
  const { reset, register, watch, setValue, setError, formState, handleSubmit } = form;
  const { reset: resetCreate } = create;

  useEffect(() => {
    if (!target) return;
    clientRef.current = uuidv7();
    setStudent(target.student);
    setOfflineError(null);
    reset(newPaymentFormValues(limaToday(), target.chargeId));
    resetCreate();
  }, [target, reset, resetCreate]);

  const [allocation, chargeIds, enrollmentId, periods, method] = watch([
    'allocation',
    'chargeIds',
    'enrollmentId',
    'advancePeriods',
    'method',
  ]);
  const suggestion = account.data
    ? suggestedAmount(account.data, allocation, chargeIds, enrollmentId, periods)
    : null;
  const pending = create.isPending || savingOffline;
  const networkFailed = isApiError(create.error) && create.error.code === 'NETWORK_ERROR';

  const onSubmit = handleSubmit((data) => {
    if (!student) return;
    create.mutate(toPaymentPayload(student.id, data, clientRef.current, today), {
      onSuccess: (result) => onDone({ kind: 'online', result }),
      onError: (error) => applyApiFieldErrors(error, setError, FIELDS),
    });
  });

  /** Same clientRef: if the online attempt did land, the sync answers `duplicate`. */
  const saveOffline = handleSubmit(async (data) => {
    if (!student) return;
    setSavingOffline(true);
    const out = await capturePaymentOffline({
      userId: me.id,
      siteId: student.siteId,
      student,
      amount: data.amount,
      method: data.method,
      operationNumber: data.operationNumber,
      notes: data.notes,
      clientRef: clientRef.current,
    });
    setSavingOffline(false);
    if (out.kind === 'stored') {
      onDone({
        kind: 'offline',
        provisionalNumber: out.provisionalNumber,
        studentName: fullName(student),
      });
    } else {
      setOfflineError(
        out.kind === 'revoked'
          ? 'Este celular fue bloqueado: no puede guardar cobros sin conexión.'
          : 'Este navegador no permite guardar datos sin conexión.',
      );
    }
  });

  const errors = formState.errors;
  return (
    <Modal
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={student ? `Registrar pago · ${fullName(student)}` : 'Registrar pago'}
      description="Se emite un recibo con número correlativo del local."
      size="lg"
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="payment-form" disabled={pending || !account.data}>
            {create.isPending ? <Spinner /> : null}
            Registrar pago
          </Button>
        </>
      }
    >
      {!student ? (
        <StudentPicker id="pay-student" onPick={setStudent} />
      ) : account.isPending ? (
        <Spinner label="Cargando la cuenta del alumno" />
      ) : account.isError ? (
        <Alert tone="error">
          <p>{errorMessage(account.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => account.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : (
        <form id="payment-form" noValidate onSubmit={onSubmit} className="space-y-4">
          {create.error && !networkFailed ? (
            <Alert tone="error">{errorMessage(create.error)}</Alert>
          ) : null}
          {networkFailed ? (
            <Alert tone="error">
              <p>{errorMessage(create.error)}</p>
              <p>Si lo vuelves a intentar no se cobrará dos veces.</p>
              {offline.enabled ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={pending}
                  onClick={() => void saveOffline()}
                >
                  <CloudOff aria-hidden="true" />
                  Guardar como cobro sin conexión
                </Button>
              ) : null}
            </Alert>
          ) : null}
          {offlineError ? <Alert tone="error">{offlineError}</Alert> : null}
          <p className="rounded-lg bg-mist px-3 py-2 text-sm text-ink">
            {ACCOUNT_STATUS_LABELS[account.data.status]} · Pendiente{' '}
            <strong>{formatMoney(account.data.pendingAmount)}</strong>
            {account.data.overdueCharges > 0
              ? ` · vencido ${formatMoney(account.data.overdueAmount)}`
              : ''}
            {account.data.creditBalance !== '0.00'
              ? ` · saldo a favor ${formatMoney(account.data.creditBalance)}`
              : ''}
          </p>
          <PaymentAllocation form={form} account={account.data} />
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="pay-amount"
              label="Monto recibido (S/)"
              hint={
                suggestion ? (
                  <button
                    type="button"
                    className="inline-flex min-h-6 items-center font-semibold text-accent underline pointer-coarse:min-h-11"
                    onClick={() => setValue('amount', suggestion, { shouldValidate: true })}
                  >
                    Usar {formatMoney(suggestion)}
                  </button>
                ) : undefined
              }
              error={errors.amount?.message}
            >
              {(c) => <Input {...c} {...register('amount')} inputMode="decimal" maxLength={9} />}
            </FormField>
            <FormField id="pay-method" label="Método" error={errors.method?.message}>
              {(c) => (
                <Select {...c} {...register('method')}>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {METHOD_LABELS[m]}
                    </option>
                  ))}
                </Select>
              )}
            </FormField>
            <FormField
              id="pay-operation"
              label="N.º de operación"
              optional={method === 'CASH'}
              hint={method === 'CASH' ? undefined : 'El código que muestra Yape, Plin o el banco.'}
              error={errors.operationNumber?.message}
            >
              {(c) => (
                <Input {...c} {...register('operationNumber')} maxLength={60} autoComplete="off" />
              )}
            </FormField>
            <FormField id="pay-date" label="Fecha del pago" error={errors.paidOn?.message}>
              {(c) => (
                <Input
                  {...c}
                  {...register('paidOn')}
                  type="date"
                  min={earliestPaidOn(today)}
                  max={today}
                />
              )}
            </FormField>
          </div>
          <FormField
            id="pay-notes"
            label="Nota interna"
            optional
            hint="No sale en el recibo ni la ve el apoderado."
            error={errors.notes?.message}
          >
            {(c) => <Input {...c} {...register('notes')} maxLength={500} />}
          </FormField>
        </form>
      )}
    </Modal>
  );
}
