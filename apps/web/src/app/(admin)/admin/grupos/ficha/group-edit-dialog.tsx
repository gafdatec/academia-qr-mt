'use client';

import { GROUP_STATUSES, type GroupDto } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { FormProvider, type Path, useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import {
  type GroupEditFormData,
  type GroupEditFormInput,
  groupEditFormSchema,
  groupEditValues,
  toGroupUpdatePayload,
} from '@/lib/catalog/group-form';
import { useUpdateGroup } from '@/lib/catalog/groups-api';
import { GROUP_STATUS_LABELS } from '@/lib/catalog/labels';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';
import { GroupFormFields } from '../group-form-fields';

const FIELDS: Path<GroupEditFormInput>[] = [
  'name',
  'category',
  'minBirthYear',
  'maxBirthYear',
  'coachName',
  'capacity',
  'status',
];

const STATUS_HINTS = {
  ACTIVE: 'Recibe matrículas y se toma asistencia.',
  INACTIVE: 'No recibe matrículas nuevas ni se reanudan las pausadas.',
} as const;

export function GroupEditDialog({
  group,
  onClose,
  onSaved,
}: {
  /** `null` = closed. */
  group: GroupDto | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const update = useUpdateGroup();
  const form = useForm<GroupEditFormInput, unknown, GroupEditFormData>({
    resolver: zodResolver(groupEditFormSchema),
    defaultValues: group ? groupEditValues(group) : undefined,
  });
  const { reset, register, formState } = form;
  const { reset: resetUpdate } = update;

  useEffect(() => {
    if (!group) return;
    reset(groupEditValues(group));
    resetUpdate();
  }, [group, reset, resetUpdate]);

  const onSubmit = form.handleSubmit((data) => {
    if (!group) return;
    const input = toGroupUpdatePayload(group, data);
    if (Object.keys(input).length === 0) {
      onClose();
      return;
    }
    update.mutate(
      { id: group.id, input },
      {
        onSuccess: (saved) => onSaved(`Se guardaron los cambios del grupo ${saved.name}.`),
        onError: (error) => applyApiFieldErrors(error, form.setError, FIELDS),
      },
    );
  });

  const pending = update.isPending;
  return (
    <Modal
      open={group !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={group ? `Editar ${group.name}` : 'Editar grupo'}
      description="El local de un grupo no cambia. Los horarios se editan en la ficha."
      size="lg"
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="group-edit-form" disabled={pending}>
            {pending ? <Spinner /> : null}
            Guardar cambios
          </Button>
        </>
      }
    >
      <FormProvider {...form}>
        <form id="group-edit-form" noValidate onSubmit={onSubmit} className="space-y-4">
          {update.error ? <Alert tone="error">{errorMessage(update.error)}</Alert> : null}
          <GroupFormFields idPrefix="edit-group" />
          <FormField
            id="edit-group-status"
            label="Estado"
            hint={STATUS_HINTS[form.watch('status')]}
            error={formState.errors.status?.message}
          >
            {(c) => (
              <Select {...c} {...register('status')}>
                {GROUP_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {GROUP_STATUS_LABELS[s]}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        </form>
      </FormProvider>
    </Modal>
  );
}
