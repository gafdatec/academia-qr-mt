'use client';

import { Bell } from 'lucide-react';
import Link from 'next/link';
import { Popover } from 'radix-ui';
import { useState } from 'react';
import { NotificationRow } from '@/components/notifications/notification-row';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { notificationHref, notificationsHref } from '@/lib/notifications/links';
import {
  useLatestNotifications,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useUnreadCount,
} from '@/lib/notifications/notifications-api';
import { PORTAL_SCOPE, useAdminNotificationScope } from '@/lib/notifications/scope';
import type { NotificationItem, NotificationScope } from '@/lib/notifications/types';

/** Bell of the admin top bar: notices of the active site scope. */
export function NotificationsBell() {
  return <BellPopover scope={useAdminNotificationScope()} />;
}

/** Bell of the family portal (no `x-site-id`). */
export function PortalNotificationsBell() {
  return <BellPopover scope={PORTAL_SCOPE} />;
}

/**
 * Unread badge (polled every minute while online) and, when opened, the latest notices. A notice
 * with a destination is a link (it is marked as read on the way); the rest mark as read on click.
 */
function BellPopover({ scope }: { scope: NotificationScope }) {
  const [open, setOpen] = useState(false);
  const count = useUnreadCount(scope);
  const latest = useLatestNotifications(scope, open);
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead(scope);
  const unread = latest.data?.unread ?? count.data?.unread ?? 0;
  const badge = unread > 9 ? '9+' : String(unread);

  const read = (item: NotificationItem) => {
    if (item.readAt === null) markRead.mutate(item.id);
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        data-tour="notifications"
        aria-label={unread > 0 ? `Notificaciones: ${unread} sin leer` : 'Notificaciones'}
        className="relative inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-heading hover:bg-accent-soft"
      >
        <Bell aria-hidden="true" className="size-5" />
        {unread > 0 ? (
          <span
            aria-hidden="true"
            className="absolute top-1.5 right-1.5 min-w-5 rounded-full bg-danger-solid px-1 text-center text-[0.7rem] leading-5 font-bold text-white ring-2 ring-surface"
          >
            {badge}
          </span>
        ) : null}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-label="Notificaciones recientes"
          className="z-50 w-[min(24rem,calc(100vw-1.5rem))] rounded-xl border border-line bg-surface text-ink shadow-xl focus:outline-none"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
            <h2 className="font-semibold text-heading">Notificaciones</h2>
            <Button
              variant="link"
              size="sm"
              disabled={unread === 0 || markAll.isPending}
              onClick={() => markAll.mutate()}
            >
              Marcar todas como leídas
            </Button>
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {latest.isPending ? (
              <div className="flex justify-center p-6 text-heading">
                <Spinner className="size-6" label="Cargando notificaciones" />
              </div>
            ) : latest.isError ? (
              <div role="alert" className="space-y-2 p-4 text-sm text-danger">
                <p>{errorMessage(latest.error)}</p>
                <Button variant="secondary" size="sm" onClick={() => latest.refetch()}>
                  Reintentar
                </Button>
              </div>
            ) : latest.data.items.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted">No tienes notificaciones.</p>
            ) : (
              <ul className="divide-y divide-line">
                {latest.data.items.map((item) => {
                  const href = notificationHref(item, scope);
                  const unreadNote =
                    item.readAt === null ? (
                      <span className="sr-only">
                        {href ? ' (se marcará como leída)' : 'Marcar como leída'}
                      </span>
                    ) : null;
                  return (
                    <li key={item.id}>
                      {href ? (
                        <Link
                          href={href}
                          onClick={() => {
                            read(item);
                            setOpen(false);
                          }}
                          className="block px-4 py-3 hover:bg-mist"
                        >
                          <NotificationRow item={item} compact />
                          {unreadNote}
                        </Link>
                      ) : (
                        <button
                          type="button"
                          onClick={() => read(item)}
                          className="block w-full px-4 py-3 text-left hover:bg-mist"
                        >
                          <NotificationRow item={item} compact />
                          {unreadNote}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="border-t border-line p-2">
            <Button variant="ghost" block asChild>
              <Link href={notificationsHref(scope)} onClick={() => setOpen(false)}>
                Ver todas
              </Link>
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
