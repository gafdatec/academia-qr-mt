'use client';

import type { AttendanceStatusName } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { useCorrectAttendance } from '@/lib/attendance/attendance-api';
import {
  type CorrectionFormData,
  correctionFormSchema,
  toCorrectionPayload,
} from '@/lib/attendance/attendance-form';
import { ATTENDANCE_STATUS_LABELS, STATUS_CHOICES } from '@/lib/attendance/labels';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';
import { formatCalendarDate } from '@/lib/people/labels';

export interface CorrectionTarget {
  id: string;
  status: AttendanceStatusName;
  studentName: string;
  groupName: string;
  sessionDate: string;
}

interface CorrectionFormInput {
  status: AttendanceStatusName;
  notes: string;
}

/** Correction of a record (B8 `PATCH /attendance/:id`): status and/or note, reason audited. */
export function CorrectionDialog({
  target,
  onClose,
  onDone,
}: {
  target: CorrectionTarget | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const correct = useCorrectAttendance();
  const form = useForm<CorrectionFormInput, unknown, CorrectionFormData>({
    resolver: zodResolver(correctionFormSchema),
  });
  const { reset, register, formState } = form;
  const { reset: resetCorrect } = correct;

  useEffect(() => {
    if (!target) return;
    reset({ status: target.status, notes: '' });
    resetCorrect();
  }, [target, reset, resetCorrect]);

  const onSubmit = form.handleSubmit((data) => {
    if (!target) return;
    correct.mutate(
      { id: target.id, input: toCorrectionPayload(target.status, data) },
      {
        onSuccess: () => onDone(`Se corrigió la asistencia de ${target.studentName}.`),
        onError: (error) => applyApiFieldErrors(error, form.setError, ['status', 'notes']),
      },
    );
  });

  const pending = correct.isPending;
  return (
    <Modal
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Corregir asistencia"
      description={
        target
          ? `${target.studentName} · ${target.groupName} · ${formatCalendarDate(target.sessionDate)}`
          : undefined
      }
      size="sm"
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="attendance-correction-form" disabled={pending}>
            {pending ? <Spinner /> : null}
            Guardar
          </Button>
        </>
      }
    >
      <form id="attendance-correction-form" noValidate onSubmit={onSubmit} className="space-y-4">
        {correct.error ? <Alert tone="error">{errorMessage(correct.error)}</Alert> : null}
        <FormField id="correction-status" label="Estado" error={formState.errors.status?.message}>
          {(c) => (
            <Select {...c} {...register('status')}>
              {STATUS_CHOICES.map((s) => (
                <option key={s} value={s}>
                  {ATTENDANCE_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
          )}
        </FormField>
        <FormField
          id="correction-notes"
          label="Motivo de la corrección"
          hint="Reemplaza la nota anterior y queda en la auditoría."
          error={formState.errors.notes?.message}
        >
          {(c) => <Input {...c} {...register('notes')} maxLength={500} />}
        </FormField>
      </form>
    </Modal>
  );
}
