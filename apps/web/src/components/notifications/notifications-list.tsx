'use client';

import { ArrowRight, CheckCheck } from 'lucide-react';
import Link from 'next/link';
import { FilterChips } from '@/components/filter-chips';
import { NotificationRow } from '@/components/notifications/notification-row';
import { Pagination } from '@/components/pagination';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { enumParam, useClampPage, useListParams } from '@/lib/layout/list-params';
import { notificationHref } from '@/lib/notifications/links';
import {
  NOTIFICATIONS_PAGE_SIZE,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotificationsList,
} from '@/lib/notifications/notifications-api';
import type { NotificationFilter, NotificationScope } from '@/lib/notifications/types';
import { useOnline } from '@/lib/offline/online';

const FILTERS: readonly { value: NotificationFilter; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'unread', label: 'Sin leer' },
];

/**
 * F19 · filter and page in the URL ("Atrás" from a notice's link comes back to the same page).
 * The API allows at most 50 per page, so there is no 25/50/100 choice here.
 */
const LIST = { filter: enumParam<NotificationFilter>('ver', ['all', 'unread'], 'all') };

/**
 * Full list of the caller's own notices (B11 `GET /notifications`), shared by `/admin` and
 * `/portal`: filter, pages, "mark as read", "mark all" and a link when the notice has one.
 */
export function NotificationsList({
  scope,
  title,
  description,
}: {
  scope: NotificationScope;
  title: string;
  description: string;
}) {
  const online = useOnline();
  const params = useListParams(LIST);
  const { filter } = params.values;
  const { page, setPage } = params;
  const list = useNotificationsList(scope, filter, page);
  useClampPage(page, list.data?.total, NOTIFICATIONS_PAGE_SIZE, setPage);
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead(scope);
  const unread = list.data?.unread ?? 0;

  const choose = (value: NotificationFilter) => params.set({ filter: value });

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">{title}</h1>
          <p className="text-muted">{description}</p>
        </div>
        <Button
          variant="secondary"
          disabled={unread === 0 || markAll.isPending}
          onClick={() => markAll.mutate()}
        >
          {markAll.isPending ? <Spinner /> : <CheckCheck aria-hidden="true" />}
          Marcar todas como leídas
        </Button>
      </header>

      <FilterChips
        legend="Filtrar notificaciones"
        options={FILTERS.map((f) => ({
          ...f,
          label: f.value === 'unread' && unread > 0 ? `${f.label} (${unread})` : f.label,
        }))}
        value={filter}
        onChange={choose}
      />

      {markAll.isError || markRead.isError ? (
        <Alert tone="error">
          <p>{errorMessage(markAll.error ?? markRead.error)}</p>
        </Alert>
      ) : null}

      {list.isPending ? (
        <div className="flex justify-center py-10 text-heading">
          <Spinner className="size-8" label="Cargando notificaciones" />
        </div>
      ) : list.isError ? (
        <Alert tone="error">
          <p>
            {online
              ? errorMessage(list.error)
              : 'Sin conexión: las notificaciones se ven cuando vuelva Internet.'}
          </p>
          <Button variant="secondary" size="sm" onClick={() => list.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : list.data.items.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-8 text-center text-muted">
          {filter === 'unread' ? 'No tienes notificaciones sin leer.' : 'No tienes notificaciones.'}
        </p>
      ) : (
        <div className="space-y-4">
          <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
            {list.data.items.map((item) => {
              const href = notificationHref(item, scope);
              const unreadItem = item.readAt === null;
              return (
                <li key={item.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
                  <div className="flex-1">
                    <NotificationRow item={item} />
                  </div>
                  <div className="flex flex-wrap gap-2 self-start">
                    {href ? (
                      <Button variant="secondary" size="sm" asChild>
                        <Link
                          href={href}
                          onClick={() => {
                            if (unreadItem) markRead.mutate(item.id);
                          }}
                        >
                          Ver detalle
                          <ArrowRight aria-hidden="true" />
                        </Link>
                      </Button>
                    ) : null}
                    {unreadItem ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={markRead.isPending && markRead.variables === item.id}
                        onClick={() => markRead.mutate(item.id)}
                      >
                        Marcar como leída
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          <Pagination
            page={page}
            pageSize={NOTIFICATIONS_PAGE_SIZE}
            total={list.data.total}
            onPageChange={setPage}
          />
        </div>
      )}
    </div>
  );
}
