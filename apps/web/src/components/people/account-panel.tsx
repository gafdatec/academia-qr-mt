'use client';

import type { PersonAccountDto } from '@alq/shared';
import { KeyRound, Power, PowerOff, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { TemporaryPasswordDialog } from '@/components/temporary-password-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatRelative } from '@/lib/format';
import {
  type AccountOwner,
  useCreateAccount,
  useResetAccountPassword,
  useSetAccountStatus,
} from '@/lib/people/accounts-api';
import { ACCOUNT_STATUS_LABELS } from '@/lib/people/labels';

type AccountAction = 'create' | 'reset' | 'activate' | 'deactivate';

const LOGIN_HINT: Record<AccountOwner, string> = {
  student: 'Ingresará con su número de documento.',
  guardian: 'Ingresará con su correo electrónico.',
};

const COPY: Record<AccountAction, { title: string; confirm: string; body: string }> = {
  create: {
    title: 'Crear cuenta del portal',
    confirm: 'Crear cuenta',
    body: 'Se generará una contraseña temporal que verás una sola vez; al ingresar deberá crear una nueva.',
  },
  reset: {
    title: 'Restablecer contraseña',
    confirm: 'Generar contraseña temporal',
    body: 'Se cerrarán sus sesiones y deberá crear una nueva contraseña al ingresar.',
  },
  activate: {
    title: 'Activar cuenta',
    confirm: 'Activar',
    body: 'Podrá volver a ingresar al portal con su contraseña.',
  },
  deactivate: {
    title: 'Desactivar cuenta',
    confirm: 'Desactivar',
    body: 'Perderá el acceso al portal de inmediato (se cierran sus sesiones). Podrás activarla después.',
  },
};

/** Portal account of a student or guardian (B6). Temporary passwords are shown once. */
export function AccountPanel({
  owner,
  ownerId,
  name,
  account,
  canWrite,
  blockedReason,
  onDone,
  compact = false,
}: {
  owner: AccountOwner;
  ownerId: string;
  name: string;
  account: PersonAccountDto | null;
  canWrite: boolean;
  /** Why a new account cannot be created yet (e.g. student not active). */
  blockedReason: string | null;
  onDone: (message: string) => void;
  /** F35: a mini card of the student record's header (smaller title). */
  compact?: boolean;
}) {
  const create = useCreateAccount(owner);
  const reset = useResetAccountPassword(owner);
  const status = useSetAccountStatus(owner);
  const [action, setAction] = useState<AccountAction | null>(null);
  const { reset: clearCreate } = create;
  const { reset: clearReset } = reset;
  const { reset: clearStatus } = status;

  useEffect(() => {
    if (action === null) return;
    clearCreate(); // a previous password was already shown and dismissed
    clearReset();
    clearStatus();
  }, [action, clearCreate, clearReset, clearStatus]);

  const current = action === 'create' ? create : action === 'reset' ? reset : status;
  const confirm = () => {
    if (!action) return;
    const finish = (message: string) => () => {
      setAction(null);
      onDone(message);
    };
    if (action === 'create') create.mutate(ownerId, { onSuccess: finish('Se creó la cuenta.') });
    else if (action === 'reset') {
      reset.mutate(ownerId, { onSuccess: finish('Se restableció la contraseña.') });
    } else {
      const next = action === 'activate' ? 'ACTIVE' : 'INACTIVE';
      status.mutate(
        { id: ownerId, status: next },
        {
          onSuccess: finish(
            action === 'activate' ? 'Se activó la cuenta.' : 'Se desactivó la cuenta.',
          ),
        },
      );
    }
  };

  const created = create.data;
  const password =
    action === null ? (created?.temporaryPassword ?? reset.data?.temporaryPassword ?? null) : null;
  const copy = COPY[action ?? 'create'];

  return (
    <section
      data-tour="record-account"
      aria-labelledby={`${owner}-account`}
      className={compact ? 'space-y-2' : 'space-y-3'}
    >
      <h2
        id={`${owner}-account`}
        className={compact ? 'text-base font-bold text-heading' : 'text-lg font-bold text-heading'}
      >
        Cuenta del portal
      </h2>
      {account ? (
        <div className="space-y-2 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-semibold break-all text-heading">{account.username}</span>
            <Badge
              tone={
                account.status === 'ACTIVE'
                  ? 'success'
                  : account.status === 'LOCKED'
                    ? 'danger'
                    : 'muted'
              }
            >
              {ACCOUNT_STATUS_LABELS[account.status]}
            </Badge>
            {account.mustChangePassword ? (
              <Badge tone="warning">Debe cambiar su contraseña</Badge>
            ) : null}
          </p>
          <p className="text-muted">
            {account.lastLoginAt
              ? `Último ingreso ${formatRelative(account.lastLoginAt)}`
              : 'Nunca ingresó'}
          </p>
          {account.status === 'LOCKED' ? (
            <p className="text-muted">
              Se bloqueó por intentos fallidos: se desbloquea sola en unos minutos o desde Usuarios
              (administrador del sistema).
            </p>
          ) : null}
          {canWrite ? (
            <div className="flex flex-wrap gap-2 pt-1">
              <Button variant="secondary" size="sm" onClick={() => setAction('reset')}>
                <KeyRound aria-hidden="true" />
                Restablecer contraseña
              </Button>
              {account.status === 'INACTIVE' ? (
                <Button variant="secondary" size="sm" onClick={() => setAction('activate')}>
                  <Power aria-hidden="true" />
                  Activar
                </Button>
              ) : (
                <Button variant="secondary" size="sm" onClick={() => setAction('deactivate')}>
                  <PowerOff aria-hidden="true" />
                  Desactivar
                </Button>
              )}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2 text-sm">
          <p className="text-muted">Todavía no tiene cuenta. {LOGIN_HINT[owner]}</p>
          {blockedReason ? <p className="text-muted">{blockedReason}</p> : null}
          {canWrite ? (
            <Button
              variant="secondary"
              size="sm"
              disabled={blockedReason !== null}
              onClick={() => setAction('create')}
            >
              <UserPlus aria-hidden="true" />
              Crear cuenta
            </Button>
          ) : null}
        </div>
      )}

      <ConfirmDialog
        open={action !== null}
        onOpenChange={(open) => {
          if (!open) setAction(null);
        }}
        title={copy.title}
        confirmLabel={copy.confirm}
        danger={action === 'deactivate'}
        pending={current.isPending}
        error={current.error}
        onConfirm={confirm}
      >
        <p>
          <strong>{name}</strong>. {copy.body}
        </p>
      </ConfirmDialog>
      <TemporaryPasswordDialog
        title={created ? 'Cuenta creada' : 'Nueva contraseña temporal'}
        password={password}
        username={created?.account.username ?? account?.username ?? ''}
        onDone={() => {
          create.reset();
          reset.reset();
        }}
      />
    </section>
  );
}
