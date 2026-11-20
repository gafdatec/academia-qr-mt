'use client';

import { DOCUMENT_TYPES, type GuardianDto } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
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
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';
import {
  type GuardianEditFormData,
  type GuardianEditFormInput,
  guardianEditFormSchema,
  guardianEditValues,
  toGuardianUpdatePayload,
} from '@/lib/people/guardian-form';
import { useUpdateGuardian } from '@/lib/people/guardians-api';
import { DOCUMENT_TYPE_LABELS, fullName } from '@/lib/people/labels';

const FIELDS: Path<GuardianEditFormInput>[] = [
  'firstName',
  'lastName',
  'documentType',
  'documentNumber',
  'phone',
  'email',
  'address',
  'notifyByEmail',
];

export function GuardianEditDialog({
  guardian,
  onClose,
  onSaved,
}: {
  /** `null` = closed. */
  guardian: GuardianDto | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const update = useUpdateGuardian();
  const form = useForm<GuardianEditFormInput, unknown, GuardianEditFormData>({
    resolver: zodResolver(guardianEditFormSchema),
    defaultValues: guardian ? guardianEditValues(guardian) : undefined,
  });
  const { reset, register, formState } = form;
  const { errors } = formState;
  const { reset: resetUpdate } = update;

  useEffect(() => {
    if (!guardian) return;
    reset(guardianEditValues(guardian));
    resetUpdate();
  }, [guardian, reset, resetUpdate]);

  const onSubmit = form.handleSubmit((data) => {
    if (!guardian) return;
    const input = toGuardianUpdatePayload(guardian, data);
    if (Object.keys(input).length === 0) {
      onClose();
      return;
    }
    update.mutate(
      { id: guardian.id, input },
      {
        onSuccess: (saved) => onSaved(`Se guardaron los cambios de ${fullName(saved)}.`),
        onError: (error) => applyApiFieldErrors(error, form.setError, FIELDS),
      },
    );
  });

  const pending = update.isPending;
  return (
    <Modal
      open={guardian !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={guardian ? `Editar a ${fullName(guardian)}` : 'Editar apoderado'}
      description={
        guardian?.hasAccount
          ? 'Si cambias el correo, cambia también su usuario del portal.'
          : 'Los cambios se ven en las fichas de todos sus hijos.'
      }
      size="lg"
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="guardian-edit-form" disabled={pending}>
            {pending ? <Spinner /> : null}
            Guardar cambios
          </Button>
        </>
      }
    >
      <form id="guardian-edit-form" noValidate onSubmit={onSubmit} className="space-y-4">
        {update.error ? <Alert tone="error">{errorMessage(update.error)}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="guardian-first-name" label="Nombres" error={errors.firstName?.message}>
            {(c) => <Input {...c} {...register('firstName')} autoComplete="off" />}
          </FormField>
          <FormField id="guardian-last-name" label="Apellidos" error={errors.lastName?.message}>
            {(c) => <Input {...c} {...register('lastName')} autoComplete="off" />}
          </FormField>
          <FormField id="guardian-doc-type" label="Documento" error={errors.documentType?.message}>
            {(c) => (
              <Select {...c} {...register('documentType')}>
                {DOCUMENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {DOCUMENT_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
          <FormField
            id="guardian-doc-number"
            label="Número de documento"
            error={errors.documentNumber?.message}
          >
            {(c) => <Input {...c} {...register('documentNumber')} autoComplete="off" />}
          </FormField>
          <FormField id="guardian-phone" label="Celular" error={errors.phone?.message}>
            {(c) => (
              <Input {...c} {...register('phone')} type="tel" inputMode="tel" autoComplete="off" />
            )}
          </FormField>
          <FormField id="guardian-email" label="Correo electrónico" error={errors.email?.message}>
            {(c) => (
              <Input
                {...c}
                {...register('email')}
                type="email"
                inputMode="email"
                autoComplete="off"
              />
            )}
          </FormField>
        </div>
        <FormField id="guardian-address" label="Dirección" optional error={errors.address?.message}>
          {(c) => <Input {...c} {...register('address')} autoComplete="off" />}
        </FormField>
        <Checkbox {...register('notifyByEmail')} label="Enviar avisos por correo" />
      </form>
    </Modal>
  );
}
