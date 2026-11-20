'use client';

import { type EnrollmentDto, type LeaveResultDto, limaToday } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import {
  daysLabel,
  type LeaveFormData,
  type LeaveFormInput,
  leaveFormSchema,
  leavePreview,
  leaveStartBounds,
  newLeaveFormValues,
  toLeavePayload,
} from '@/lib/catalog/leave-form';
import { useCreateLeave } from '@/lib/catalog/leaves-api';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';
import { formatCalendarDate } from '@/lib/people/labels';

/** Message after saving: the API answers the real next date (the preview was an estimate). */
export function leaveDoneMessage(
  enrollment: Pick<EnrollmentDto, 'student' | 'group'>,
  result: LeaveResultDto,
): string {
  const { leave } = result;
  const base = `Descanso de ${enrollment.student.firstName} en ${enrollment.group.name} del ${formatCalendarDate(leave.startDate)} al ${formatCalendarDate(leave.endDate)} (${daysLabel(leave.days)}).`;
  if (leave.shiftDays === 0) return `${base} Sus fechas de pago no cambian.`;
  const moved =
    result.shiftedCharges > 0
      ? ` Se movieron ${result.shiftedCharges === 1 ? '1 cuota' : `${result.shiftedCharges} cuotas`}.`
      : '';
  const next = result.nextPeriodStart
    ? ` Próxima cuota: ${formatCalendarDate(result.nextPeriodStart)}.`
    : '';
  return `${base} Los vencimientos se corrieron ${daysLabel(leave.shiftDays)}.${moved}${next}`;
}

/**
 * F15 "Registrar descanso" (B13 `POST /enrollments/:id/leaves`): an injured student rests;
 * those days the QR does not check in and the monthly cycle moves forward the same days. The
 * preview shows how the due dates move before confirming.
 */
export function LeaveDialog({
  enrollment,
  onClose,
  onDone,
}: {
  enrollment: EnrollmentDto | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const create = useCreateLeave();
  const today = limaToday();
  const start = enrollment?.startDate ?? today;
  const schema = useMemo(() => leaveFormSchema({ startDate: start }, today), [start, today]);
  const bounds = leaveStartBounds({ startDate: start }, today);
  const form = useForm<LeaveFormInput, unknown, LeaveFormData>({
    resolver: zodResolver(schema),
    defaultValues: newLeaveFormValues(today),
  });
  const { reset, register, formState, watch } = form;
  const { reset: resetCreate } = create;

  useEffect(() => {
    if (!enrollment) return;
    reset(newLeaveFormValues(laterStart(enrollment.startDate)));
    resetCreate();
  }, [enrollment, reset, resetCreate]);

  const [startDate, endDate] = watch(['startDate', 'endDate']);
  const preview = enrollment ? leavePreview(enrollment, startDate, endDate) : null;

  const onSubmit = form.handleSubmit((data) => {
    if (!enrollment) return;
    create.mutate(
      { enrollmentId: enrollment.id, input: toLeavePayload(data) },
      {
        onSuccess: (result) => onDone(leaveDoneMessage(enrollment, result)),
        onError: (error) =>
          applyApiFieldErrors(error, form.setError, ['startDate', 'endDate', 'reason']),
      },
    );
  });

  const pending = create.isPending;
  return (
    <Modal
      open={enrollment !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Registrar descanso"
      description={
        enrollment
          ? `${enrollment.student.firstName} ${enrollment.student.lastName} · ${enrollment.group.name}`
          : undefined
      }
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="leave-form" disabled={pending}>
            {pending ? <Spinner /> : null}
            Registrar descanso
          </Button>
        </>
      }
    >
      <form id="leave-form" noValidate onSubmit={onSubmit} className="space-y-4">
        {create.error ? <Alert tone="error">{errorMessage(create.error)}</Alert> : null}
        <p className="text-sm text-ink">
          Por ejemplo, una lesión. Esos días no tiene clase: su QR no registra asistencia y no
          cuenta como falta.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="leave-start" label="Desde" error={formState.errors.startDate?.message}>
            {(c) => (
              <Input
                {...c}
                {...register('startDate')}
                type="date"
                min={bounds.min}
                max={bounds.max}
              />
            )}
          </FormField>
          <FormField
            id="leave-end"
            label="Hasta (inclusive)"
            error={formState.errors.endDate?.message}
          >
            {(c) => <Input {...c} {...register('endDate')} type="date" min={startDate} />}
          </FormField>
        </div>
        <FormField
          id="leave-reason"
          label="Motivo"
          hint="Solo lo ve el personal. Ejemplo: esguince de tobillo, reposo médico."
          error={formState.errors.reason?.message}
        >
          {(c) => <Input {...c} {...register('reason')} maxLength={300} />}
        </FormField>
        <LeavePreviewBox preview={preview} />
      </form>
    </Modal>
  );
}

/** The default first day is today, or the start of an enrollment that begins later. */
function laterStart(enrollmentStart: string): string {
  const today = limaToday();
  return enrollmentStart > today ? enrollmentStart : today;
}

function LeavePreviewBox({ preview }: { preview: ReturnType<typeof leavePreview> }) {
  if (!preview) return null;
  return (
    <div role="status" className="space-y-1 rounded-lg bg-mist px-3 py-2 text-sm text-ink">
      <p className="font-semibold text-heading">Antes de confirmar · {daysLabel(preview.days)}</p>
      {preview.kind === 'shift' ? (
        <>
          <p>
            Los vencimientos de sus mensualidades se corren{' '}
            <strong>{daysLabel(preview.days)}</strong> (también su día de pago).
          </p>
          {preview.nextFrom && preview.nextTo ? (
            <p>
              Próxima cuota: {formatCalendarDate(preview.nextFrom)} →{' '}
              <strong>{formatCalendarDate(preview.nextTo)}</strong>
            </p>
          ) : (
            <p>El mes en curso se alarga esos días; las cuotas siguientes vencen después.</p>
          )}
        </>
      ) : (
        <p>Su plan no corre los vencimientos: el descanso solo bloquea el QR esos días.</p>
      )}
    </div>
  );
}
