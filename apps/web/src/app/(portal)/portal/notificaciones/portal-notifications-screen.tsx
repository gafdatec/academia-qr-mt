'use client';

import { NotificationsList } from '@/components/notifications/notifications-list';
import { useSession } from '@/lib/auth/session-context';
import { PORTAL_SCOPE } from '@/lib/notifications/scope';

/** `/portal/notificaciones`: the family's own notices (B11; never with `x-site-id`). */
export function PortalNotificationsScreen() {
  const me = useSession();
  return (
    <NotificationsList
      scope={PORTAL_SCOPE}
      title="Notificaciones"
      description={
        me.role === 'GUARDIAN'
          ? 'Asistencias, pagos, cuotas y clases canceladas de tus hijos.'
          : 'Tus avisos de la academia.'
      }
    />
  );
}
