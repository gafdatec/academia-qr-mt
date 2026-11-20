'use client';

import { type MeSite, STUDENT_STATUSES, type StudentDto } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo } from 'react';
import { FormProvider, type Path, useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';
import { fullName, STUDENT_STATUS_LABELS } from '@/lib/people/labels';
import {
  type StudentEditFormData,
  type StudentEditFormInput,
  studentEditFormSchema,
  studentEditValues,
  toStudentUpdatePayload,
} from '@/lib/people/student-form';
import { useUpdateStudent } from '@/lib/people/students-api';
import { StudentFormFields } from '../student-form-fields';

const STATUS_HINTS = {
  ACTIVE: 'Entrena y se le toma asistencia.',
  SUSPENDED: 'Pausa temporal (por ejemplo, por salud o deuda).',
  WITHDRAWN: 'Dejó la academia. Su cuenta del portal sigue activa hasta que la desactives.',
} as const;

export function StudentEditDialog({
  student,
  sites,
  onClose,
  onSaved,
}: {
  /** `null` = closed. */
  student: StudentDto | null;
  sites: readonly MeSite[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const update = useUpdateStudent();
  const form = useForm<StudentEditFormInput, unknown, StudentEditFormData>({
    resolver: zodResolver(studentEditFormSchema),
    defaultValues: student ? studentEditValues(student) : undefined,
  });
  const { reset } = form;
  const { reset: resetUpdate } = update;
  const fields = useMemo(
    () => (student ? Object.keys(studentEditValues(student)) : []) as Path<StudentEditFormInput>[],
    [student],
  );

  useEffect(() => {
    if (!student) return;
    reset(studentEditValues(student));
    resetUpdate();
  }, [student, reset, resetUpdate]);

  // Its current site stays selectable even if it is not among the admin's active sites.
  const siteOptions =
    student && !sites.some((s) => s.id === student.site.id) ? [student.site, ...sites] : sites;

  const onSubmit = form.handleSubmit((data) => {
    if (!student) return;
    const input = toStudentUpdatePayload(student, data);
    if (Object.keys(input).length === 0) {
      onClose();
      return;
    }
    update.mutate(
      { id: student.id, input },
      {
        onSuccess: (saved) => onSaved(`Se guardaron los cambios de ${fullName(saved)}.`),
        onError: (error) => applyApiFieldErrors(error, form.setError, fields),
      },
    );
  });

  const pending = update.isPending;
  const { register, formState } = form;
  return (
    <Modal
      open={student !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={student ? `Editar a ${fullName(student)}` : 'Editar alumno'}
      size="lg"
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="student-edit-form" disabled={pending}>
            {pending ? <Spinner /> : null}
            Guardar cambios
          </Button>
        </>
      }
    >
      <FormProvider {...form}>
        <form id="student-edit-form" noValidate onSubmit={onSubmit} className="space-y-4">
          {update.error ? <Alert tone="error">{errorMessage(update.error)}</Alert> : null}
          <StudentFormFields
            idPrefix="edit-student"
            sites={siteOptions}
            siteHint="Para trasladarlo, primero finaliza sus matrículas abiertas."
          />
          <FormField
            id="edit-student-status"
            label="Estado"
            hint={STATUS_HINTS[form.watch('status')]}
            error={formState.errors.status?.message}
          >
            {(c) => (
              <Select {...c} {...register('status')}>
                {STUDENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STUDENT_STATUS_LABELS[s]}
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
