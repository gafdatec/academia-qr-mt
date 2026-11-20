'use client';

import { type EnrollmentDto, limaToday } from '@alq/shared';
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
  type EnrollmentEndFormData,
  enrollmentEndFormSchema,
  laterDate,
  toEnrollmentEndPayload,
} from '@/lib/catalog/enrollment-form';
import { useEndEnrollment } from '@/lib/catalog/enrollments-api';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';

interface EndFormInput {
  endDate: string;
  reason: string;
}

/** Ends an open enrollment (terminal). Changing group = end here + a new enrollment. */
export function EnrollmentEndDialog({
  enrollment,
  onClose,
  onDone,
}: {
  enrollment: EnrollmentDto | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const end = useEndEnrollment();
  const today = limaToday();
  const start = enrollment?.startDate ?? today;
  // ISO dates compare as strings (Math.max would coerce them to NaN).
  const latest = laterDate(start, today);
  const schema = useMemo(() => enrollmentEndFormSchema(start, today), [start, today]);
  const form = useForm<EndFormInput, unknown, EnrollmentEndFormData>({
    resolver: zodResolver(schema),
    defaultValues: { endDate: latest, reason: '' },
  });
  const { reset, register, formState } = form;
  const { reset: resetEnd } = end;

  useEffect(() => {
    if (!enrollment) return;
    reset({ endDate: latest, reason: '' });
    resetEnd();
  }, [enrollment, latest, reset, resetEnd]);

  const onSubmit = form.handleSubmit((data) => {
    if (!enrollment) return;
    end.mutate(
      { id: enrollment.id, input: toEnrollmentEndPayload(data) },
      {
        onSuccess: () =>
          onDone(
            `Se finalizó la matrícula de ${enrollment.student.firstName} en ${enrollment.group.name}.`,
          ),
        onError: (error) => applyApiFieldErrors(error, form.setError, ['endDate', 'reason']),
      },
    );
  });

  const pending = end.isPending;
  return (
    <Modal
      open={enrollment !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Finalizar matrícula"
      size="sm"
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="enrollment-end-form"
            disabled={pending}
            className="bg-danger-solid hover:bg-danger-solid/90 active:bg-danger-solid"
          >
            {pending ? <Spinner /> : null}
            Finalizar
          </Button>
        </>
      }
    >
      <form id="enrollment-end-form" noValidate onSubmit={onSubmit} className="space-y-4">
        {end.error ? <Alert tone="error">{errorMessage(end.error)}</Alert> : null}
        {enrollment ? (
          <p className="text-sm text-ink">
            {enrollment.student.firstName} {enrollment.student.lastName} deja el grupo{' '}
            <strong>{enrollment.group.name}</strong>: libera su cupo y no se emiten más cuotas de
            esta matrícula. No se puede deshacer; para volver se crea una matrícula nueva.
          </p>
        ) : null}
        <FormField
          id="enrollment-end-date"
          label="Último día"
          error={formState.errors.endDate?.message}
        >
          {(c) => <Input {...c} {...register('endDate')} type="date" min={start} max={latest} />}
        </FormField>
        <FormField
          id="enrollment-end-reason"
          label="Motivo"
          optional
          hint="Por ejemplo: cambio de grupo, se retiró."
          error={formState.errors.reason?.message}
        >
          {(c) => <Input {...c} {...register('reason')} maxLength={200} />}
        </FormField>
      </form>
    </Modal>
  );
}
