'use client';

import type { UserDto } from '@alq/shared';
import { EllipsisVertical, KeyRound, LockOpen, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { Badge } from '@/components/ui/badge';
import { menuItemClass } from '@/components/ui/menu';
import { ROLE_LABELS } from '@/lib/auth/routes';
import { formatRelative } from '@/lib/format';
import { isLocked, isStaffRole } from '@/lib/users/user-form';
import { UserBadges } from './user-badges';

export type UserAction = 'edit' | 'reset-password' | 'unlock' | 'delete' | 'restore';

const itemClass = menuItemClass;

/** Actions the API accepts for this row (self and family accounts have limits, B5). */
export function availableActions(user: UserDto, self: boolean): UserAction[] {
  if (user.deletedAt) return isStaffRole(user.role) ? ['restore'] : [];
  const actions: UserAction[] = ['edit'];
  if (!self) actions.push('reset-password');
  if (isLocked(user)) actions.push('unlock');
  if (!self && isStaffRole(user.role)) actions.push('delete');
  return actions;
}

const LABELS: Record<UserAction, { label: string; Icon: typeof Pencil }> = {
  edit: { label: 'Editar', Icon: Pencil },
  'reset-password': { label: 'Restablecer contraseña', Icon: KeyRound },
  unlock: { label: 'Desbloquear', Icon: LockOpen },
  delete: { label: 'Eliminar', Icon: Trash2 },
  restore: { label: 'Restaurar', Icon: RotateCcw },
};

export function UserRow({
  user,
  self,
  onAction,
}: {
  user: UserDto;
  self: boolean;
  onAction: (action: UserAction, user: UserDto) => void;
}) {
  const name = `${user.firstName} ${user.lastName}`;
  const actions = availableActions(user, self);
  return (
    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-semibold break-words text-heading">{name}</span>
          {self ? <Badge>Tú</Badge> : null}
          <UserBadges user={user} />
        </p>
        <p className="text-sm break-all text-muted">{user.email ?? user.username}</p>
        <p className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="font-medium text-ink">{ROLE_LABELS[user.role]}</span>
          {user.sites.map((site) => (
            <Badge key={site.id} tone="neutral" title={site.name}>
              {site.code}
            </Badge>
          ))}
        </p>
        <p className="text-xs text-muted">
          {user.lastLoginAt
            ? `Último ingreso ${formatRelative(user.lastLoginAt)}`
            : 'Nunca ingresó'}
        </p>
      </div>
      {actions.length > 0 ? (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger
            aria-label={`Acciones para ${name}`}
            className="inline-flex size-11 shrink-0 items-center justify-center self-end rounded-lg border border-line text-heading hover:bg-accent-soft sm:self-start"
          >
            <EllipsisVertical aria-hidden="true" className="size-5" />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={6}
              className="z-50 w-60 rounded-xl border border-line bg-surface p-1.5 shadow-xl"
            >
              {actions.map((action) => {
                const { label, Icon } = LABELS[action];
                return (
                  <DropdownMenu.Item
                    key={action}
                    className={itemClass}
                    onSelect={() => onAction(action, user)}
                  >
                    <Icon aria-hidden="true" />
                    {label}
                  </DropdownMenu.Item>
                );
              })}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      ) : null}
    </div>
  );
}
