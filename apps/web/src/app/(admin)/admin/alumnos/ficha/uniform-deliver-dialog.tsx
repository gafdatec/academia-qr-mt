'use client';

import { limaToday, type StudentUniformDto, type UniformDeliveryDto } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo } from 'react';
import { type Path, useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { formatMoney } from '@/lib/format';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';
import {
  newUniformFormValues,
  toUniformPayload,
  type UniformFormData,
  type UniformFormInput,
  uniformFormSchema,
} from '@/lib/people/uniform-form';
import { useDeliverUniform } from '@/lib/people/uniforms-api';

const FIELDS = Object.keys(newUniformFormValues('2000-01-01')) as Path<UniformFormInput>[];

/**
 * F15 "Registrar entrega" (B13 `POST /students/:id/uniform-deliveries`). Independent of the
 * payment: a uniform may be handed over with a balance still owed.
 */
export function UniformDeliverDialog({
  target,
  studentId,
  onClose,
  onSaved,
}: {
  /** `chargeId` preselects a pending UNIFORM charge ('' = none). */
  target: { uniform: StudentUniformDto; chargeId: string } | null;
  studentId: string;
  onClose: () => void;
  onSaved: (delivery: UniformDeliveryDto) => void;
}) {
  const today = limaToday();
  const schema = useMemo(() => uniformFormSchema(today), [today]);
  const deliver = useDeliverUniform();
  const form = useForm<UniformFormInput, unknown, UniformFormData>({
    resolver: zodResolver(schema),
    defaultValues: newUniformFormValues(today),
  });
  const { reset, register, formState, setError, handleSubmit } = form;
  const { reset: resetDeliver } = deliver;

  useEffect(() => {
    if (!target) return;
    reset(newUniformFormValues(limaToday(), target.chargeId));
    resetDeliver();
  }, [target, reset, resetDeliver]);

  const onSubmit = handleSubmit((data) =>
    deliver.mutate(
      { studentId, input: toUniformPayload(data) },
      {
        onSuccess: onSaved,
        onError: (error) => applyApiFieldErrors(error, setError, FIELDS),
      },
    ),
  );

  const errors = formState.errors;
  const pending = target?.uniform.pendingCharges ?? [];
  return (
    <Modal
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Registrar entrega de uniforme"
      description="Queda constancia de qué se entregó, cuándo y a quién."
      dismissible={!deliver.isPending}
      footer={
        <>
          <Button variant="secondary" disabled={deliver.isPending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="uniform-form" disabled={deliver.isPending}>
            {deliver.isPending ? <Spinner /> : null}
            Registrar entrega
          </Button>
        </>
      }
    >
      <form id="uniform-form" noValidate onSubmit={onSubmit} className="space-y-4">
        {deliver.error ? <Alert tone="error">{errorMessage(deliver.error)}</Alert> : null}
        <FormField
          id="uniform-charge"
          label="Cargo del uniforme"
          hint="Puede entregarse aunque todavía tenga saldo."
          error={errors.chargeId?.message}
        >
          {(c) => (
            <Select {...c} {...register('chargeId')}>
              {pending.map((charge) => (
                <option key={charge.id} value={charge.id}>
                  {charge.description}
                  {charge.balance !== '0.00' ? ` · falta ${formatMoney(charge.balance)}` : ''}
                </option>
              ))}
              <option value="">Sin cargo (incluido en otro concepto)</option>
            </Select>
          )}
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="uniform-items" label="Qué se entregó" error={errors.items?.message}>
            {(c) => (
              <Input
                {...c}
                {...register('items')}
                maxLength={200}
                placeholder="Camiseta, short y medias · talla 12"
              />
            )}
          </FormField>
          <FormField id="uniform-date" label="Fecha de entrega" error={errors.deliveredOn?.message}>
            {(c) => <Input {...c} {...register('deliveredOn')} type="date" max={today} />}
          </FormField>
        </div>
        <FormField
          id="uniform-received"
          label="Quién lo recibió"
          optional
          hint="Ejemplo: Rosa Quispe (mamá). No se guarda en la auditoría."
          error={errors.receivedBy?.message}
        >
          {(c) => <Input {...c} {...register('receivedBy')} maxLength={120} />}
        </FormField>
        <FormField
          id="uniform-notes"
          label="Nota interna"
          optional
          hint="No la ve la familia. Ejemplo: falta el buzo, se entrega la próxima semana."
          error={errors.notes?.message}
        >
          {(c) => <Input {...c} {...register('notes')} maxLength={300} />}
        </FormField>
      </form>
    </Modal>
  );
}
