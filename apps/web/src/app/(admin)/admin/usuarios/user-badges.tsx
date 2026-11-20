import type { UserDto } from '@alq/shared';
import { Badge } from '@/components/ui/badge';
import { isLocked } from '@/lib/users/user-form';

/** Status chips of a user row: deleted, inactive, locked, pending password change. */
export function UserBadges({ user, now }: { user: UserDto; now?: Date }) {
  if (user.deletedAt) return <Badge tone="danger">Eliminado</Badge>;
  return (
    <>
      {user.status === 'INACTIVE' ? (
        <Badge tone="muted">Inactivo</Badge>
      ) : isLocked(user, now) ? (
        <Badge tone="danger">Bloqueado</Badge>
      ) : (
        <Badge tone="success">Activo</Badge>
      )}
      {user.mustChangePassword ? <Badge tone="warning">Contraseña temporal</Badge> : null}
    </>
  );
}
