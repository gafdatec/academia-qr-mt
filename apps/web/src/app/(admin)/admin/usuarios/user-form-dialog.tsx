'use client';

import type { StaffRole, UserDto } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { type Path, useForm } from 'react-hook-form';
import { TemporaryPasswordDialog } from '@/components/temporary-password-dialog';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';
import { useSiteOptions } from '@/lib/sites/sites-api';
import {
  newUserFormValues,
  toUserCreatePayload,
  toUserUpdatePayload,
  type UserFormData,
  type UserFormInput,
  userFormSchema,
  userFormValues,
} from '@/lib/users/user-form';
import { useCreateUser, useUpdateUser } from '@/lib/users/users-api';
import { UserFormFields } from './user-form-fields';

const FIELDS = Object.keys(newUserFormValues()) as Path<UserFormInput>[];

/** Staff account form. `target`: `'new'`, a staff user to edit, or `null` (closed). */
export function UserFormDialog({
  target,
  meId,
  onClose,
  onSaved,
}: {
  target: (UserDto & { role: StaffRole }) | 'new' | null;
  meId: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const create = useCreateUser();
  const update = useUpdateUser();
  const editing = target !== null && target !== 'new' ? target : null;
  const self = editing?.id === meId;
  const mutation = editing ? update : create;
  const sites = useSiteOptions(target !== null);

  const form = useForm<UserFormInput, unknown, UserFormData>({
    resolver: zodResolver(userFormSchema),
    defaultValues: newUserFormValues(),
  });
  const { reset } = form;
  const { reset: resetUpdate } = update;
  const { reset: resetCreate } = create;

  useEffect(() => {
    if (target === null) return;
    reset(target === 'new' ? newUserFormValues() : userFormValues(target));
    resetUpdate();
    resetCreate(); // the previous temporary password (if any) was already shown and dismissed
  }, [target, reset, resetUpdate, resetCreate]);

  const onError = (error: unknown) => {
    applyApiFieldErrors(error, form.setError, FIELDS);
  };

  const onSubmit = form.handleSubmit((data) => {
    if (editing) {
      const input = toUserUpdatePayload(editing, data, { self });
      if (Object.keys(input).length === 0) {
        onClose();
        return;
      }
      update.mutate(
        { id: editing.id, input, self },
        {
          onSuccess: (user) =>
            onSaved(`Se guardaron los cambios de ${user.firstName} ${user.lastName}.`),
          onError,
        },
      );
    } else {
      create.mutate(toUserCreatePayload(data), {
        onSuccess: ({ user }) =>
          onSaved(`Se creó la cuenta de ${user.firstName} ${user.lastName}.`),
        onError,
      });
    }
  });

  const pending = mutation.isPending;
  const created = create.data;
  return (
    <>
      <Modal
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={editing ? `Editar a ${editing.firstName} ${editing.lastName}` : 'Nuevo usuario'}
        description={
          editing
            ? 'Cambiar rol, estado o locales cierra sus sesiones abiertas.'
            : 'Se generará una contraseña temporal que verás una sola vez.'
        }
        dismissible={!pending}
        footer={
          <>
            <Button variant="secondary" disabled={pending} onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" form="user-form" disabled={pending}>
              {pending ? <Spinner /> : null}
              {editing ? 'Guardar cambios' : 'Crear usuario'}
            </Button>
          </>
        }
      >
        <form id="user-form" noValidate onSubmit={onSubmit} className="space-y-5">
          {mutation.error ? <Alert tone="error">{errorMessage(mutation.error)}</Alert> : null}
          <UserFormFields
            form={form}
            mode={editing ? 'edit' : 'create'}
            self={self}
            sites={{ data: sites.data, loading: sites.isPending, error: sites.error }}
          />
        </form>
      </Modal>
      <TemporaryPasswordDialog
        title="Cuenta creada"
        password={target === null && created ? created.temporaryPassword : null}
        username={created?.user.username ?? ''}
        onDone={() => create.reset()}
      />
    </>
  );
}
