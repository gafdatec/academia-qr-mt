'use client';

import type { UserDto } from '@alq/shared';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { TemporaryPasswordDialog } from '@/components/temporary-password-dialog';
import {
  useDeleteUser,
  useResetUserPassword,
  useRestoreUser,
  useUnlockUser,
} from '@/lib/users/users-api';

export type PendingAction = {
  kind: 'reset-password' | 'unlock' | 'delete' | 'restore';
  user: UserDto;
};

const COPY = {
  'reset-password': {
    title: 'Restablecer contraseña',
    confirm: 'Generar contraseña temporal',
    danger: false,
    body: (name: string) =>
      `Se generará una contraseña temporal para ${name}, se cerrarán sus sesiones y deberá crear una nueva al ingresar.`,
    done: (name: string) => `Se restableció la contraseña de ${name}.`,
  },
  unlock: {
    title: 'Desbloquear cuenta',
    confirm: 'Desbloquear',
    danger: false,
    body: (name: string) =>
      `La cuenta de ${name} se bloqueó por intentos fallidos. Al desbloquearla podrá volver a ingresar con su contraseña.`,
    done: (name: string) => `Se desbloqueó la cuenta de ${name}.`,
  },
  delete: {
    title: 'Eliminar usuario',
    confirm: 'Eliminar',
    danger: true,
    body: (name: string) =>
      `${name} perderá el acceso de inmediato (se cierran sus sesiones y dispositivos). Podrás restaurar la cuenta después.`,
    done: (name: string) => `Se eliminó la cuenta de ${name}.`,
  },
  restore: {
    title: 'Restaurar usuario',
    confirm: 'Restaurar',
    danger: false,
    body: (name: string) =>
      `La cuenta de ${name} volverá activa. Por seguridad, restablece su contraseña antes de entregársela.`,
    done: (name: string) => `Se restauró la cuenta de ${name}.`,
  },
} as const;

/** Confirmation for the row actions; the reset shows the new temporary password once. */
export function UserActionDialogs({
  action,
  onClose,
  onDone,
}: {
  action: PendingAction | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const reset = useResetUserPassword();
  const unlock = useUnlockUser();
  const remove = useDeleteUser();
  const restore = useRestoreUser();
  const [resetUsername, setResetUsername] = useState('');
  const mutations = { 'reset-password': reset, unlock, delete: remove, restore };
  const { reset: clearReset } = reset;
  const { reset: clearUnlock } = unlock;
  const { reset: clearRemove } = remove;
  const { reset: clearRestore } = restore;

  useEffect(() => {
    if (!action) return;
    clearReset();
    clearUnlock();
    clearRemove();
    clearRestore();
  }, [action, clearReset, clearUnlock, clearRemove, clearRestore]);

  const kind = action?.kind ?? 'unlock';
  const copy = COPY[kind];
  const current = mutations[kind];
  const name = action ? `${action.user.firstName} ${action.user.lastName}` : '';

  const confirm = () => {
    if (!action) return;
    const id = action.user.id;
    const finish = () => onDone(copy.done(name));
    if (kind === 'reset-password') {
      setResetUsername(action.user.username);
      reset.mutate(id, { onSuccess: finish });
    } else if (kind === 'unlock') unlock.mutate(id, { onSuccess: finish });
    else if (kind === 'delete') remove.mutate(id, { onSuccess: finish });
    else restore.mutate(id, { onSuccess: finish });
  };

  return (
    <>
      <ConfirmDialog
        open={action !== null}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={copy.title}
        confirmLabel={copy.confirm}
        danger={copy.danger}
        pending={current.isPending}
        error={current.error}
        onConfirm={confirm}
      >
        <p>{copy.body(name)}</p>
      </ConfirmDialog>
      <TemporaryPasswordDialog
        title="Nueva contraseña temporal"
        password={action === null && reset.data ? reset.data.temporaryPassword : null}
        username={resetUsername}
        onDone={() => reset.reset()}
      />
    </>
  );
}
