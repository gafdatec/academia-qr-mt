'use client';

import { type GroupDto, MAX_SCHEDULES_PER_GROUP, type MeSite, WEEKDAYS } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { CalendarClock, Plus, Trash2 } from 'lucide-react';
import { useEffect } from 'react';
import { FormProvider, type Path, useFieldArray, useForm } from 'react-hook-form';
import { SlotFields } from '@/components/catalog/slot-fields';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { FormSection } from '@/components/ui/form-section';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import {
  type GroupCreateFormData,
  type GroupCreateFormInput,
  groupCreateFormSchema,
  newGroupFormValues,
  toGroupCreatePayload,
} from '@/lib/catalog/group-form';
import { useCreateGroup } from '@/lib/catalog/groups-api';
import { emptySlot } from '@/lib/catalog/schedule-form';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';
import { GroupFormFields } from './group-form-fields';

const FIELDS = Object.keys(newGroupFormValues(null)) as Path<GroupCreateFormInput>[];

/** New group with its weekly classes (more slots can be added later from the record). */
export function GroupCreateDialog({
  open,
  defaultSiteId,
  sites,
  onClose,
  onCreated,
}: {
  open: boolean;
  defaultSiteId: string | null;
  sites: readonly MeSite[];
  onClose: () => void;
  onCreated: (group: GroupDto) => void;
}) {
  const create = useCreateGroup();
  const form = useForm<GroupCreateFormInput, unknown, GroupCreateFormData>({
    resolver: zodResolver(groupCreateFormSchema),
    defaultValues: newGroupFormValues(defaultSiteId),
  });
  const { reset, register, formState, control } = form;
  const { reset: resetCreate } = create;
  const slots = useFieldArray({ control, name: 'schedules' });

  useEffect(() => {
    if (!open) return;
    reset(newGroupFormValues(defaultSiteId));
    resetCreate();
  }, [open, defaultSiteId, reset, resetCreate]);

  const onSubmit = form.handleSubmit((data) => {
    create.mutate(toGroupCreatePayload(data), {
      onSuccess: onCreated,
      onError: (error) => applyApiFieldErrors(error, form.setError, FIELDS),
    });
  });

  const pending = create.isPending;
  const full = slots.fields.length >= MAX_SCHEDULES_PER_GROUP;
  const errors = formState.errors;
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Nuevo grupo"
      description="Los horarios son de Lima (24 h). Puedes agregar o cambiar horarios después."
      size="lg"
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="group-create-form" disabled={pending}>
            {pending ? <Spinner /> : null}
            Crear grupo
          </Button>
        </>
      }
    >
      <FormProvider {...form}>
        <form id="group-create-form" noValidate onSubmit={onSubmit} className="space-y-5">
          {create.error ? <Alert tone="error">{errorMessage(create.error)}</Alert> : null}
          <FormField id="new-group-site" label="Local" error={errors.siteId?.message}>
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
          <GroupFormFields idPrefix="new-group" />
          <FormSection title="Horario semanal" icon={CalendarClock}>
            {errors.schedules?.message ? (
              <p className="text-sm font-medium text-danger">{errors.schedules.message}</p>
            ) : null}
            {slots.fields.length === 0 ? (
              <p className="text-sm text-muted">Sin horarios: agrégalos aquí o desde la ficha.</p>
            ) : null}
            <ol className="space-y-3">
              {slots.fields.map((field, index) => (
                <li key={field.id} className="space-y-2 rounded-lg border border-line p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">Clase {index + 1}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Quitar la clase ${index + 1}`}
                      onClick={() => slots.remove(index)}
                    >
                      <Trash2 aria-hidden="true" />
                      Quitar
                    </Button>
                  </div>
                  <SlotFields
                    idPrefix={`new-group-slot-${index}`}
                    register={(name) => register(`schedules.${index}.${name}`)}
                    errors={errors.schedules?.[index]}
                  />
                </li>
              ))}
            </ol>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={full}
              title={full ? `Máximo ${MAX_SCHEDULES_PER_GROUP} horarios` : undefined}
              onClick={() => {
                // Same hours two days later (Mon → Wed): the usual pattern, and no overlap.
                const last = form.getValues(`schedules.${slots.fields.length - 1}`);
                const next = last
                  ? WEEKDAYS[(WEEKDAYS.indexOf(last.weekday) + 2) % WEEKDAYS.length]
                  : undefined;
                slots.append(last && next ? { ...last, weekday: next } : emptySlot());
              }}
            >
              <Plus aria-hidden="true" />
              Agregar clase
            </Button>
          </FormSection>
        </form>
      </FormProvider>
    </Modal>
  );
}
