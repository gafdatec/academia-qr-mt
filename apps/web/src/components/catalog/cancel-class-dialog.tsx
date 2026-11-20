'use client';

import { type ClassCancellationDto, type GroupDto, limaToday } from '@alq/shared';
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
import {
  type CancellationFormData,
  type CancellationFormInput,
  cancellationFormSchema,
  slotsOn,
  toCancellationPayload,
} from '@/lib/billing/billing-forms';
import { useCancelClass } from '@/lib/billing/cancellations-api';
import { formatLongDate } from '@/lib/format';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';

const FIELDS: Path<CancellationFormInput>[] = [
  'groupId',
  'sessionDate',
  'groupScheduleId',
  'reason',
];

/**
 * The academy cancels a class (rain, field closed…): every student with an ACTIVE enrollment
 * gets a makeup credit and the guardians are notified (B10). The payment date never moves.
 */
export function CancelClassDialog({
  open,
  group,
  groups,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** Fixed group (group record); null = choose from `groups`. */
  group: GroupDto | null;
  groups: readonly GroupDto[];
  onClose: () => void;
  onSaved: (cancellation: ClassCancellationDto) => void;
}) {
  const today = limaToday();
  const schema = useMemo(() => cancellationFormSchema(today), [today]);
  const cancel = useCancelClass();
  const form = useForm<CancellationFormInput, unknown, CancellationFormData>({
    resolver: zodResolver(schema),
    defaultValues: { groupId: '', sessionDate: today, groupScheduleId: '', reason: '' },
  });
  const { reset, register, watch, setValue, formState, setError, handleSubmit } = form;
  const { reset: resetCancel } = cancel;

  useEffect(() => {
    if (!open) return;
    reset({ groupId: group?.id ?? '', sessionDate: limaToday(), groupScheduleId: '', reason: '' });
    resetCancel();
  }, [open, group, reset, resetCancel]);

  const [groupId, sessionDate, scheduleId] = watch(['groupId', 'sessionDate', 'groupScheduleId']);
  const chosen = group ?? groups.find((g) => g.id === groupId) ?? null;
  const slots = chosen ? slotsOn(chosen.schedules, sessionDate) : [];
  // A slot of another weekday is never sent (the date or the group changed).
  useEffect(() => {
    if (scheduleId && !slots.some((s) => s.id === scheduleId)) setValue('groupScheduleId', '');
  }, [scheduleId, slots, setValue]);

  const onSubmit = handleSubmit((data) =>
    cancel.mutate(toCancellationPayload(data), {
      onSuccess: onSaved,
      onError: (error) => applyApiFieldErrors(error, setError, FIELDS),
    }),
  );

  const errors = formState.errors;
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={group ? `Cancelar clase · ${group.name}` : 'Cancelar clase'}
      description="Cada alumno con matrícula activa recibe una clase de recuperación y sus apoderados reciben un aviso. La fecha de pago no cambia."
      dismissible={!cancel.isPending}
      footer={
        <>
          <Button variant="secondary" disabled={cancel.isPending} onClick={onClose}>
            Volver
          </Button>
          <Button
            type="submit"
            form="cancel-class-form"
            className="bg-danger-solid hover:bg-danger-solid/90 active:bg-danger-solid"
            disabled={cancel.isPending}
          >
            {cancel.isPending ? <Spinner /> : null}
            Cancelar la clase
          </Button>
        </>
      }
    >
      <form id="cancel-class-form" noValidate onSubmit={onSubmit} className="space-y-4">
        {cancel.error ? <Alert tone="error">{errorMessage(cancel.error)}</Alert> : null}
        {group ? null : (
          <FormField id="cancel-group" label="Grupo" error={errors.groupId?.message}>
            {(c) => (
              <Select {...c} {...register('groupId')}>
                <option value="">Elige el grupo…</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id="cancel-date"
            label="Fecha de la clase"
            hint={/^\d{4}-\d{2}-\d{2}$/.test(sessionDate) ? formatLongDate(sessionDate) : undefined}
            error={errors.sessionDate?.message}
          >
            {(c) => <Input {...c} {...register('sessionDate')} type="date" />}
          </FormField>
          <FormField
            id="cancel-slot"
            label="Horario"
            hint={chosen && slots.length === 0 ? 'El grupo no tiene clase ese día.' : undefined}
            error={errors.groupScheduleId?.message}
          >
            {(c) => (
              <Select {...c} {...register('groupScheduleId')} disabled={slots.length === 0}>
                <option value="">Todo el día</option>
                {slots.map((s) => (
                  <option key={s.id} value={s.id}>
                    Solo {s.startTime}–{s.endTime}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        </div>
        <FormField
          id="cancel-reason"
          label="Motivo"
          hint="Lo verán los apoderados en el aviso. Ejemplo: lluvia intensa, cancha cerrada."
          error={errors.reason?.message}
        >
          {(c) => <Input {...c} {...register('reason')} maxLength={300} autoComplete="off" />}
        </FormField>
      </form>
    </Modal>
  );
}
