'use client';

import type { UserDto } from '@alq/shared';
import { useEffect, useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { ROLE_LABELS } from '@/lib/auth/routes';
import { type EditableStatus, editableStatus } from '@/lib/users/user-form';
import { useUpdateUser } from '@/lib/users/users-api';

/**
 * Guardian/student portal accounts: here only the status changes (their profile lives in the
 * student/guardian record, F4; the API answers 409 USER_ROLE_NOT_MANAGED to anything else).
 */
export function FamilyStatusDialog({
  user,
  onClose,
  onSaved,
}: {
  user: UserDto | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const id = useId();
  const update = useUpdateUser();
  const { reset } = update;
  const [status, setStatus] = useState<EditableStatus>('ACTIVE');

  useEffect(() => {
    if (!user) return;
    setStatus(editableStatus(user));
    reset();
  }, [user, reset]);

  const save = () => {
    if (!user) return;
    if (status === editableStatus(user)) {
      onClose();
      return;
    }
    update.mutate(
      { id: user.id, input: { status } },
      {
        onSuccess: () =>
          onSaved(
            `La cuenta de ${user.firstName} ${user.lastName} quedó ${status === 'ACTIVE' ? 'activa' : 'inactiva'}.`,
          ),
      },
    );
  };

  return (
    <Modal
      open={user !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={user ? `${user.firstName} ${user.lastName}` : 'Cuenta'}
      description={
        user ? `Cuenta de ${ROLE_LABELS[user.role].toLowerCase()} · ${user.username}` : undefined
      }
      size="sm"
      dismissible={!update.isPending}
      footer={
        <>
          <Button variant="secondary" disabled={update.isPending} onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={update.isPending} onClick={save}>
            {update.isPending ? <Spinner /> : null}
            Guardar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Alert tone="info">
          Los datos de apoderados y alumnos se editan desde su ficha. Aquí solo puedes activar o
          desactivar el acceso al portal.
        </Alert>
        {update.error ? <Alert tone="error">{errorMessage(update.error)}</Alert> : null}
        <div className="space-y-1.5">
          <Label htmlFor={id}>Acceso al portal</Label>
          <Select
            id={id}
            value={status}
            onChange={(event) => setStatus(event.target.value as EditableStatus)}
          >
            <option value="ACTIVE">Activo</option>
            <option value="INACTIVE">Inactivo</option>
          </Select>
        </div>
      </div>
    </Modal>
  );
}
