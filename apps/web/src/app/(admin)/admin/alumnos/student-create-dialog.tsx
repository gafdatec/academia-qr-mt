'use client';

import type { MeSite, StudentDto } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { UserRound, UsersRound } from 'lucide-react';
import { useEffect } from 'react';
import { FormProvider, type Path, useForm } from 'react-hook-form';
import { GuardianEntryFields } from '@/components/people/guardian-entry-fields';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormSection } from '@/components/ui/form-section';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { applyApiFieldErrors, applyGuardianEntryError } from '@/lib/forms/api-field-errors';
import {
  newStudentFormValues,
  type StudentCreateFormData,
  type StudentCreateFormInput,
  studentCreateFormSchema,
  toStudentCreatePayload,
} from '@/lib/people/student-form';
import { useCreateStudent } from '@/lib/people/students-api';
import { StudentFormFields } from './student-form-fields';

const FIELDS = Object.keys(newStudentFormValues(null)) as Path<StudentCreateFormInput>[];

/** New student with its first (primary) guardian; the rest are added from the record. */
export function StudentCreateDialog({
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
  onCreated: (student: StudentDto) => void;
}) {
  const create = useCreateStudent();
  const form = useForm<StudentCreateFormInput, unknown, StudentCreateFormData>({
    resolver: zodResolver(studentCreateFormSchema),
    defaultValues: newStudentFormValues(defaultSiteId),
  });
  const { reset } = form;
  const { reset: resetCreate } = create;

  useEffect(() => {
    if (!open) return;
    reset(newStudentFormValues(defaultSiteId));
    resetCreate();
  }, [open, defaultSiteId, reset, resetCreate]);

  const onSubmit = form.handleSubmit((data) => {
    create.mutate(toStudentCreatePayload(data), {
      onSuccess: onCreated,
      onError: (error) => {
        if (!applyGuardianEntryError(error, form.setError)) {
          applyApiFieldErrors(error, form.setError, FIELDS);
        }
      },
    });
  });

  const pending = create.isPending;
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Nuevo alumno"
      description="Registra al alumno y a su apoderado principal. Luego podrás agregar más apoderados, su foto y su cuenta."
      size="xl"
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="student-create-form" disabled={pending}>
            {pending ? <Spinner /> : null}
            Registrar alumno
          </Button>
        </>
      }
    >
      <FormProvider {...form}>
        <form
          id="student-create-form"
          noValidate
          onSubmit={onSubmit}
          className="space-y-6 xl:grid xl:grid-cols-2 xl:items-start xl:gap-x-6 xl:gap-y-6 xl:space-y-0"
        >
          {create.error ? (
            <Alert tone="error" className="xl:col-span-2">
              {errorMessage(create.error)}
            </Alert>
          ) : null}
          <FormSection title="Alumno" icon={UserRound} className="xl:py-4">
            <StudentFormFields idPrefix="new-student" sites={sites} />
          </FormSection>
          {/* F20: the guardian is a soft panel as tall as the student column (no half divider). */}
          <FormSection
            title="Apoderado principal"
            icon={UsersRound}
            panel
            className="xl:self-stretch"
          >
            <GuardianEntryFields idPrefix="new-student-guardian" />
          </FormSection>
        </form>
      </FormProvider>
    </Modal>
  );
}
