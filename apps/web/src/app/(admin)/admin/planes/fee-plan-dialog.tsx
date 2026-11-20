'use client';

import type { FeePlanDto, MeSite } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { type Path, useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import {
  type FeePlanFormData,
  type FeePlanFormInput,
  feePlanFormSchema,
  feePlanFormValues,
  newFeePlanFormValues,
  toFeePlanCreatePayload,
  toFeePlanUpdatePayload,
} from '@/lib/catalog/fee-plan-form';
import { useCreateFeePlan, useUpdateFeePlan } from '@/lib/catalog/fee-plans-api';
import { BILLING_MODE_LABELS, NEW_PLAN_MODES } from '@/lib/catalog/labels';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';

const FIELDS = Object.keys(newFeePlanFormValues(null)) as Path<FeePlanFormInput>[];

const MODE_HINTS = {
  ENROLLMENT_CYCLE:
    'Cada alumno paga el mismo día del mes en que empezó (15 → 15). Es la regla de la academia.',
  CALENDAR_MONTH: 'Todos pagan por mes calendario y vence el mismo día para todos.',
  SESSION_PACKAGE: 'Paquete de clases: todavía no genera cuotas automáticas.',
} as const;

/** Create (plan = null) or edit a fee plan. */
export function FeePlanDialog({
  open,
  plan,
  defaultSiteId,
  sites,
  onClose,
  onSaved,
}: {
  open: boolean;
  plan: FeePlanDto | null;
  defaultSiteId: string | null;
  sites: readonly MeSite[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const create = useCreateFeePlan();
  const update = useUpdateFeePlan();
  const current = plan ? update : create;
  const values = () => (plan ? feePlanFormValues(plan) : newFeePlanFormValues(defaultSiteId));
  const form = useForm<FeePlanFormInput, unknown, FeePlanFormData>({
    resolver: zodResolver(feePlanFormSchema),
    defaultValues: values(),
  });
  const { reset, register, formState, watch, setError } = form;
  const { reset: resetCreate } = create;
  const { reset: resetUpdate } = update;

  // biome-ignore lint/correctness/useExhaustiveDependencies: values() is derived from plan/defaultSiteId (listed)
  useEffect(() => {
    if (!open) return;
    reset(values());
    resetCreate();
    resetUpdate();
  }, [open, plan, defaultSiteId, reset, resetCreate, resetUpdate]);

  const onSubmit = form.handleSubmit((data) => {
    const onError = (error: unknown) => applyApiFieldErrors(error, setError, FIELDS);
    if (!plan) {
      if (!data.siteId) {
        setError('siteId', { message: 'Elige el local.' }, { shouldFocus: true });
        return;
      }
      create.mutate(toFeePlanCreatePayload(data), {
        onSuccess: (saved) => onSaved(`Se creó el plan ${saved.name}.`),
        onError,
      });
      return;
    }
    const input = toFeePlanUpdatePayload(plan, data);
    if (Object.keys(input).length === 0) {
      onClose();
      return;
    }
    update.mutate(
      { id: plan.id, input },
      {
        onSuccess: (saved) => onSaved(`Se guardaron los cambios del plan ${saved.name}.`),
        onError,
      },
    );
  });

  const mode = watch('billingMode');
  const inUse = (plan?.openEnrollments ?? 0) > 0;
  const modes =
    plan && !NEW_PLAN_MODES.includes(plan.billingMode)
      ? [...NEW_PLAN_MODES, plan.billingMode]
      : NEW_PLAN_MODES;
  const errors = formState.errors;
  const pending = current.isPending;
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={plan ? `Editar ${plan.name}` : 'Nuevo plan de cuota'}
      description={
        inUse
          ? `Lo usan ${plan?.openEnrollments} matrículas abiertas: los cambios rigen desde sus próximas cuotas.`
          : 'Monto en soles. Los descuentos se ponen a cada alumno al matricularlo.'
      }
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="fee-plan-form" disabled={pending}>
            {pending ? <Spinner /> : null}
            {plan ? 'Guardar cambios' : 'Crear plan'}
          </Button>
        </>
      }
    >
      <form id="fee-plan-form" noValidate onSubmit={onSubmit} className="space-y-4">
        {current.error ? <Alert tone="error">{errorMessage(current.error)}</Alert> : null}
        {plan ? null : (
          <FormField id="plan-site" label="Local" error={errors.siteId?.message}>
            {(c) => (
              <Select {...c} {...register('siteId')}>
                <option value="">Elige el local…</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id="plan-name"
            label="Nombre"
            hint="Por ejemplo: Mensualidad 3 veces por semana"
            error={errors.name?.message}
          >
            {(c) => <Input {...c} {...register('name')} maxLength={80} autoComplete="off" />}
          </FormField>
          <FormField id="plan-amount" label="Monto mensual (S/)" error={errors.amount?.message}>
            {(c) => <Input {...c} {...register('amount')} inputMode="decimal" maxLength={8} />}
          </FormField>
        </div>
        {inUse && plan ? (
          <div className="space-y-1 text-sm">
            <p className="font-semibold text-ink">Forma de cobro</p>
            <p className="text-ink">{BILLING_MODE_LABELS[plan.billingMode]}</p>
            <p className="text-muted">No se puede cambiar mientras tenga matrículas abiertas.</p>
          </div>
        ) : (
          <FormField
            id="plan-mode"
            label="Forma de cobro"
            hint={MODE_HINTS[mode]}
            error={errors.billingMode?.message}
          >
            {(c) => (
              <Select {...c} {...register('billingMode')}>
                {modes.map((m) => (
                  <option key={m} value={m}>
                    {BILLING_MODE_LABELS[m]}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        )}
        {mode === 'CALENDAR_MONTH' ? (
          <FormField
            id="plan-due-day"
            label="Día de vencimiento"
            hint="1 a 28 (todos los meses lo tienen)."
            error={errors.dueDay?.message}
          >
            {(c) => <Input {...c} {...register('dueDay')} inputMode="numeric" maxLength={2} />}
          </FormField>
        ) : null}
        {mode === 'SESSION_PACKAGE' ? (
          <FormField
            id="plan-sessions"
            label="Clases por paquete"
            error={errors.sessionsPerCycle?.message}
          >
            {(c) => (
              <Input
                {...c}
                {...register('sessionsPerCycle')}
                inputMode="numeric"
                maxLength={3}
                suffix="clases"
              />
            )}
          </FormField>
        ) : null}
        <FormField
          id="plan-description"
          label="Descripción"
          optional
          error={errors.description?.message}
        >
          {(c) => <Input {...c} {...register('description')} maxLength={300} />}
        </FormField>
      </form>
    </Modal>
  );
}
