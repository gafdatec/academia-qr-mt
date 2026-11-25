'use client';

import { type GroupDto, type GroupScheduleDto, MAX_SCHEDULES_PER_GROUP } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { type Path, useForm } from 'react-hook-form';
import { SlotFields } from '@/components/catalog/slot-fields';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useAddSchedule, useDeleteSchedule, useUpdateSchedule } from '@/lib/catalog/groups-api';
import { sortSlots, WEEKDAY_LABELS } from '@/lib/catalog/labels';
import {
  emptySlot,
  type SlotFormData,
  type SlotFormInput,
  slotFormSchema,
  slotValues,
  toSlotPayload,
  toSlotUpdatePayload,
} from '@/lib/catalog/schedule-form';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';

const FIELDS: Path<SlotFormInput>[] = ['weekday', 'startTime', 'endTime', 'location'];

type SlotAction = { kind: 'add' } | { kind: 'edit' | 'delete'; slot: GroupScheduleDto };

/** Weekly classes of a group: add, change and remove slots (past attendance is kept). */
export function GroupSchedules({
  group,
  canWrite,
  onDone,
}: {
  group: GroupDto;
  canWrite: boolean;
  onDone: (message: string) => void;
}) {
  const [action, setAction] = useState<SlotAction | null>(null);
  const remove = useDeleteSchedule();
  const slots = sortSlots(group.schedules);
  const full = slots.length >= MAX_SCHEDULES_PER_GROUP;
  const deleting = action?.kind === 'delete' ? action.slot : null;
  const done = (message: string) => {
    setAction(null);
    onDone(message);
  };

  return (
    <section data-tour="group-schedules" aria-labelledby="group-schedules" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="group-schedules" className="text-lg font-bold text-heading">
          Horario semanal
        </h2>
        {canWrite ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={full}
            title={full ? `Máximo ${MAX_SCHEDULES_PER_GROUP} horarios` : undefined}
            onClick={() => setAction({ kind: 'add' })}
          >
            <Plus aria-hidden="true" />
            Agregar clase
          </Button>
        ) : null}
      </div>
      {slots.length === 0 ? (
        <p className="text-sm text-muted">
          Sin horarios. Sin clases en la semana no se puede tomar asistencia a este grupo.
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {slots.map((slot) => (
            <li key={slot.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink">
                  {WEEKDAY_LABELS[slot.weekday]} · {slot.startTime}–{slot.endTime}
                </p>
                {slot.location ? (
                  <p className="inline-flex items-center gap-1 text-sm text-muted">
                    <MapPin aria-hidden="true" className="size-3.5" />
                    {slot.location}
                  </p>
                ) : null}
              </div>
              {canWrite ? (
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Editar la clase del ${WEEKDAY_LABELS[slot.weekday].toLowerCase()} ${slot.startTime}`}
                    onClick={() => setAction({ kind: 'edit', slot })}
                  >
                    <Pencil aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Quitar la clase del ${WEEKDAY_LABELS[slot.weekday].toLowerCase()} ${slot.startTime}`}
                    onClick={() => setAction({ kind: 'delete', slot })}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {canWrite ? (
        <SlotDialog
          group={group}
          slot={action?.kind === 'edit' ? action.slot : null}
          open={action?.kind === 'add' || action?.kind === 'edit'}
          onClose={() => setAction(null)}
          onDone={done}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) {
            setAction(null);
            remove.reset();
          }
        }}
        title="Quitar clase"
        confirmLabel="Quitar"
        danger
        pending={remove.isPending}
        error={remove.error}
        onConfirm={() => {
          if (!deleting) return;
          remove.mutate(
            { id: group.id, scheduleId: deleting.id },
            { onSuccess: () => done('Se quitó la clase del horario.') },
          );
        }}
      >
        {deleting ? (
          <p>
            Se quitará la clase del {WEEKDAY_LABELS[deleting.weekday].toLowerCase()}{' '}
            {deleting.startTime}–{deleting.endTime}. Las asistencias ya registradas se conservan.
          </p>
        ) : null}
      </ConfirmDialog>
    </section>
  );
}

function SlotDialog({
  group,
  slot,
  open,
  onClose,
  onDone,
}: {
  group: GroupDto;
  /** `null` = new slot. */
  slot: GroupScheduleDto | null;
  open: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const add = useAddSchedule();
  const update = useUpdateSchedule();
  const current = slot ? update : add;
  const others = useMemo(
    () => group.schedules.filter((s) => s.id !== slot?.id),
    [group.schedules, slot],
  );
  const form = useForm<SlotFormInput, unknown, SlotFormData>({
    resolver: zodResolver(slotFormSchema(others)),
    defaultValues: slot ? slotValues(slot) : emptySlot(),
  });
  const { reset, register, formState } = form;
  const { reset: resetAdd } = add;
  const { reset: resetUpdate } = update;

  useEffect(() => {
    if (!open) return;
    reset(slot ? slotValues(slot) : emptySlot());
    resetAdd();
    resetUpdate();
  }, [open, slot, reset, resetAdd, resetUpdate]);

  const onSubmit = form.handleSubmit((data) => {
    const onError = (error: unknown) => applyApiFieldErrors(error, form.setError, FIELDS);
    if (!slot) {
      add.mutate(
        { id: group.id, input: toSlotPayload(data) },
        { onSuccess: () => onDone('Se agregó la clase al horario.'), onError },
      );
      return;
    }
    const input = toSlotUpdatePayload(slot, data);
    if (Object.keys(input).length === 0) {
      onClose();
      return;
    }
    update.mutate(
      { id: group.id, scheduleId: slot.id, input },
      { onSuccess: () => onDone('Se actualizó la clase.'), onError },
    );
  });

  const pending = current.isPending;
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={slot ? 'Editar clase' : 'Agregar clase'}
      description="Hora de Lima (24 h). Dos clases del mismo día no pueden cruzarse."
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="slot-form" disabled={pending}>
            {pending ? <Spinner /> : null}
            Guardar
          </Button>
        </>
      }
    >
      <form id="slot-form" noValidate onSubmit={onSubmit} className="space-y-4">
        {current.error ? <Alert tone="error">{errorMessage(current.error)}</Alert> : null}
        <SlotFields idPrefix="slot" register={(name) => register(name)} errors={formState.errors} />
      </form>
    </Modal>
  );
}
