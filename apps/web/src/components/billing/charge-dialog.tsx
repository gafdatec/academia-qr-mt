'use client';

import { type ChargeDto, limaToday, MANUAL_CHARGE_CONCEPTS, moneyToCents } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo, useState } from 'react';
import { type Path, useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useCreateCharge } from '@/lib/billing/billing-api';
import {
  type ChargeFormData,
  type ChargeFormInput,
  CONCEPT_DESCRIPTIONS,
  chargeFormSchema,
  newChargeFormValues,
  toChargePayload,
} from '@/lib/billing/billing-forms';
import {
  checkPlanDraft,
  newPlanDraft,
  type PlanCheck,
  type PlanContext,
  type PlanDraft,
  presetParts,
} from '@/lib/billing/installment-plan';
import { CONCEPT_LABELS } from '@/lib/billing/labels';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';
import { fullName } from '@/lib/people/labels';
import { InstallmentPlanEditor } from './installment-plan-editor';
import { type PickedStudent, StudentPicker } from './student-picker';

const AMOUNT = /^(0|[1-9][0-9]{0,4})(\.[0-9]{1,2})?$/;

/** Plan context of the charge being typed (amount 0 until it is a valid amount). */
function newChargeContext(amount: string, dueDate: string, today: string): PlanContext {
  const text = amount.trim().replace(',', '.');
  return {
    netCents: AMOUNT.test(text) ? moneyToCents(text) : 0,
    paidCents: 0,
    dueDate: /^\d{4}-\d{2}-\d{2}$/.test(dueDate) ? dueDate : today,
    today,
  };
}

const FIELDS = Object.keys(newChargeFormValues('2000-01-01')) as Path<ChargeFormInput>[];

/** Manual charge: matrícula, uniforme, torneo u otro (the monthly fee is always automatic). */
export function ChargeDialog({
  open,
  student: preset,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** null = search the student first. */
  student: PickedStudent | null;
  onClose: () => void;
  onSaved: (charge: ChargeDto) => void;
}) {
  const [student, setStudent] = useState<PickedStudent | null>(null);
  const create = useCreateCharge();
  const today = limaToday();
  const schema = useMemo(() => chargeFormSchema(today), [today]);
  const form = useForm<ChargeFormInput, unknown, ChargeFormData>({
    resolver: zodResolver(schema),
    defaultValues: newChargeFormValues(limaToday()),
  });
  const { reset, register, formState, setValue, getValues, setError, handleSubmit, watch } = form;
  const { reset: resetCreate } = create;
  /** F15 "Pagar en partes": plan agreed when the charge is created (null = one payment). */
  const [plan, setPlan] = useState<PlanDraft | null>(null);
  const [planProblem, setPlanProblem] = useState<Extract<PlanCheck, { ok: false }> | null>(null);
  const [amount, dueDate] = watch(['amount', 'dueDate']);
  const ctx = newChargeContext(amount, dueDate, today);

  useEffect(() => {
    if (!open) return;
    setStudent(preset);
    reset(newChargeFormValues(limaToday()));
    resetCreate();
    setPlan(null);
    setPlanProblem(null);
  }, [open, preset, reset, resetCreate]);

  // A shortcut follows the amount and the due date; custom parts are left as typed.
  const planPreset = plan?.preset;
  useEffect(() => {
    if (!planPreset || planPreset === 'CUSTOM') return;
    const next = newChargeContext(amount, dueDate, limaToday());
    setPlan((p) => (p ? { ...p, parts: presetParts(planPreset, next) } : p));
  }, [planPreset, amount, dueDate]);

  const onSubmit = handleSubmit((data) => {
    if (!student) return;
    let installments: ReturnType<typeof toChargePayload>['installments'];
    if (plan) {
      const check = checkPlanDraft(plan, newChargeContext(data.amount, data.dueDate, today));
      if (!check.ok) {
        setPlanProblem(check);
        return;
      }
      installments = check.plan;
    }
    create.mutate(
      { ...toChargePayload(student.id, data), ...(installments ? { installments } : {}) },
      {
        onSuccess: onSaved,
        onError: (error) => applyApiFieldErrors(error, setError, FIELDS),
      },
    );
  });

  const errors = formState.errors;
  const concept = register('concept');
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={student ? `Nuevo cargo · ${fullName(student)}` : 'Nuevo cargo'}
      description="Matrícula, uniforme, torneo u otro concepto. Las mensualidades se generan solas."
      dismissible={!create.isPending}
      footer={
        <>
          <Button variant="secondary" disabled={create.isPending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="charge-form" disabled={create.isPending || !student}>
            {create.isPending ? <Spinner /> : null}
            Crear cargo
          </Button>
        </>
      }
    >
      {!student ? (
        <StudentPicker id="charge-student" onPick={setStudent} />
      ) : (
        <form id="charge-form" noValidate onSubmit={onSubmit} className="space-y-4">
          {create.error ? <Alert tone="error">{errorMessage(create.error)}</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="charge-concept" label="Concepto" error={errors.concept?.message}>
              {(c) => (
                <Select
                  {...c}
                  {...concept}
                  onChange={(event) => {
                    void concept.onChange(event);
                    const value = event.target.value as keyof typeof CONCEPT_DESCRIPTIONS;
                    const before = getValues('description');
                    // Keep what the admin typed; replace only our own default text.
                    if (!before || Object.values(CONCEPT_DESCRIPTIONS).includes(before)) {
                      setValue('description', CONCEPT_DESCRIPTIONS[value]);
                    }
                  }}
                >
                  {MANUAL_CHARGE_CONCEPTS.map((k) => (
                    <option key={k} value={k}>
                      {CONCEPT_LABELS[k]}
                    </option>
                  ))}
                </Select>
              )}
            </FormField>
            <FormField id="charge-amount" label="Monto (S/)" error={errors.amount?.message}>
              {(c) => <Input {...c} {...register('amount')} inputMode="decimal" maxLength={9} />}
            </FormField>
          </div>
          <FormField
            id="charge-description"
            label="Detalle"
            hint="Sale en la cuenta del alumno y en el recibo. Ejemplo: Uniforme talla 10."
            error={errors.description?.message}
          >
            {(c) => <Input {...c} {...register('description')} maxLength={200} />}
          </FormField>
          <FormField
            id="charge-due"
            label="Vence el"
            hint="Desde esa fecha (más los días de gracia del local) cuenta como deuda vencida."
            error={errors.dueDate?.message}
          >
            {(c) => <Input {...c} {...register('dueDate')} type="date" />}
          </FormField>
          <Checkbox
            label="Pagar en partes (pago a cuenta)"
            hint="Por ejemplo: la mitad ahora y la otra mitad en 15 días."
            checked={plan !== null}
            onChange={(e) => {
              setPlanProblem(null);
              setPlan(e.target.checked ? newPlanDraft(ctx) : null);
            }}
          />
          {plan ? (
            <InstallmentPlanEditor
              idPrefix="charge-plan"
              ctx={ctx}
              value={plan}
              onChange={(next) => {
                setPlan(next);
                setPlanProblem(null);
              }}
              error={planProblem}
            />
          ) : null}
        </form>
      )}
    </Modal>
  );
}
