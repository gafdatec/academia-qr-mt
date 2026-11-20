'use client';

import { NotificationsList } from '@/components/notifications/notifications-list';
import { useAdminNotificationScope } from '@/lib/notifications/scope';
import { useActiveSite } from '@/lib/site/site-context';

/** `/admin/notificaciones`: the staff member's own notices for the active site (B11). */
export function NotificationsScreen() {
  const { site } = useActiveSite();
  return (
    <NotificationsList
      scope={useAdminNotificationScope()}
      title="Notificaciones"
      description={
        site ? `Avisos de ${site.name} y avisos generales.` : 'Avisos de todos tus locales.'
      }
    />
  );
}
