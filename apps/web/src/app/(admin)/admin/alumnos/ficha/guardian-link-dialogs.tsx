'use client';

import { GUARDIAN_RELATIONSHIPS, type StudentDto, type StudentGuardianDto } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { GuardianEntryFields } from '@/components/people/guardian-entry-fields';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { applyGuardianEntryError } from '@/lib/forms/api-field-errors';
import { fullName, RELATIONSHIP_LABELS } from '@/lib/people/labels';
import {
  type LinkAddFormData,
  type LinkAddFormInput,
  type LinkEditFormData,
  type LinkEditFormInput,
  linkAddFormSchema,
  linkEditFormSchema,
  linkEditValues,
  newLinkValues,
  toLinkPatch,
} from '@/lib/people/link-form';
import {
  useAddGuardianLink,
  useRemoveGuardianLink,
  useUpdateGuardianLink,
} from '@/lib/people/students-api';

export type LinkActionKind = 'edit' | 'promote' | 'remove';
export type LinkAction = { kind: 'add' } | { kind: LinkActionKind; link: StudentGuardianDto };

type Props = {
  student: StudentDto;
  action: LinkAction | null;
  onClose: () => void;
  onDone: (message: string) => void;
};

export function GuardianLinkDialogs(props: Props) {
  const { action } = props;
  return (
    <>
      <AddLinkDialog {...props} open={action?.kind === 'add'} />
      <EditLinkDialog {...props} link={action?.kind === 'edit' ? action.link : null} />
      <LinkConfirmDialog {...props} />
    </>
  );
}

function AddLinkDialog({ student, open, onClose, onDone }: Props & { open: boolean }) {
  const add = useAddGuardianLink();
  const form = useForm<LinkAddFormInput, unknown, LinkAddFormData>({
    resolver: zodResolver(linkAddFormSchema),
    defaultValues: newLinkValues(),
  });
  const { reset } = form;
  const { reset: resetAdd } = add;
  useEffect(() => {
    if (!open) return;
    reset(newLinkValues());
    resetAdd();
  }, [open, reset, resetAdd]);

  const onSubmit = form.handleSubmit((data) =>
    add.mutate(
      { id: student.id, input: data.guardian },
      {
        onSuccess: () => onDone('Se agregó el apoderado.'),
        onError: (error) => applyGuardianEntryError(error, form.setError),
      },
    ),
  );
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={`Agregar apoderado a ${fullName(student)}`}
      description="Busca primero por documento: si ya está registrado (por ejemplo, por un hermano), solo se vincula."
      size="lg"
      dismissible={!add.isPending}
      footer={
        <>
          <Button variant="secondary" disabled={add.isPending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="link-add-form" disabled={add.isPending}>
            {add.isPending ? <Spinner /> : null}
            Agregar apoderado
          </Button>
        </>
      }
    >
      <FormProvider {...form}>
        <form id="link-add-form" noValidate onSubmit={onSubmit} className="space-y-4">
          {add.error ? <Alert tone="error">{errorMessage(add.error)}</Alert> : null}
          <GuardianEntryFields idPrefix="link-add" showPrimary />
        </form>
      </FormProvider>
    </Modal>
  );
}

function EditLinkDialog({
  student,
  link,
  onClose,
  onDone,
}: Props & { link: StudentGuardianDto | null }) {
  const update = useUpdateGuardianLink();
  const form = useForm<LinkEditFormInput, unknown, LinkEditFormData>({
    resolver: zodResolver(linkEditFormSchema),
    defaultValues: link ? linkEditValues(link) : undefined,
  });
  const { reset } = form;
  const { reset: resetUpdate } = update;
  useEffect(() => {
    if (!link) return;
    reset(linkEditValues(link));
    resetUpdate();
  }, [link, reset, resetUpdate]);

  const onSubmit = form.handleSubmit((data) => {
    if (!link) return;
    const input = toLinkPatch(link, data);
    if (Object.keys(input).length === 0) {
      onClose();
      return;
    }
    update.mutate(
      { id: student.id, guardianId: link.guardianId, input },
      { onSuccess: () => onDone('Se actualizó el vínculo.') },
    );
  });
  const { register, formState } = form;
  return (
    <Modal
      open={link !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={link ? `Vínculo de ${fullName(link)}` : 'Vínculo'}
      description={`Con ${fullName(student)}. Sus datos personales se editan desde su ficha.`}
      size="sm"
      dismissible={!update.isPending}
      footer={
        <>
          <Button variant="secondary" disabled={update.isPending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="link-edit-form" disabled={update.isPending}>
            {update.isPending ? <Spinner /> : null}
            Guardar
          </Button>
        </>
      }
    >
      <form id="link-edit-form" noValidate onSubmit={onSubmit} className="space-y-3">
        {update.error ? <Alert tone="error">{errorMessage(update.error)}</Alert> : null}
        <FormField
          id="link-edit-relationship"
          label="Parentesco"
          error={formState.errors.relationship?.message}
        >
          {(c) => (
            <Select {...c} {...register('relationship')}>
              {GUARDIAN_RELATIONSHIPS.map((r) => (
                <option key={r} value={r}>
                  {RELATIONSHIP_LABELS[r]}
                </option>
              ))}
            </Select>
          )}
        </FormField>
        <Checkbox
          {...register('receivesNotifications')}
          label="Recibe los avisos de este alumno"
          hint="Asistencia y pagos, por la app y por correo."
        />
      </form>
    </Modal>
  );
}

function LinkConfirmDialog({ student, action, onClose, onDone }: Props) {
  const update = useUpdateGuardianLink();
  const remove = useRemoveGuardianLink();
  const { reset: resetUpdate } = update;
  const { reset: resetRemove } = remove;
  const target = action && (action.kind === 'promote' || action.kind === 'remove') ? action : null;
  useEffect(() => {
    if (!action) return;
    resetUpdate();
    resetRemove();
  }, [action, resetUpdate, resetRemove]);

  const promoting = target?.kind === 'promote';
  const current = promoting ? update : remove;
  const name = target ? fullName(target.link) : '';
  const confirm = () => {
    if (!target) return;
    const ids = { id: student.id, guardianId: target.link.guardianId };
    if (promoting) {
      update.mutate(
        { ...ids, input: { isPrimary: true } },
        { onSuccess: () => onDone(`${name} es ahora el apoderado principal.`) },
      );
    } else {
      remove.mutate(ids, { onSuccess: () => onDone(`Se quitó a ${name} de este alumno.`) });
    }
  };
  return (
    <ConfirmDialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={promoting ? 'Hacer principal' : 'Quitar apoderado'}
      confirmLabel={promoting ? 'Hacer principal' : 'Quitar'}
      danger={!promoting}
      pending={current.isPending}
      error={current.error}
      onConfirm={confirm}
    >
      {promoting ? (
        <p>
          {name} será el apoderado principal de {fullName(student)} (contacto preferente). El actual
          pasa a ser un apoderado más.
        </p>
      ) : (
        <p>
          {name} dejará de ser apoderado de {fullName(student)}. Sus datos y sus otros hijos no
          cambian. Si era el único que autorizó la foto, la foto se elimina.
        </p>
      )}
    </ConfirmDialog>
  );
}
