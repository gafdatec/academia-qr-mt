import type { Metadata } from 'next';
import { PortalNotificationsScreen } from './portal-notifications-screen';

export const metadata: Metadata = { title: 'Notificaciones' };

export default function PortalNotificationsPage() {
  return <PortalNotificationsScreen />;
}
