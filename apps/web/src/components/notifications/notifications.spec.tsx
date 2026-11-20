// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '@/lib/auth/session-context';
import { type ApiCall, fakeApi, json, noContent, problem } from '@/test/fake-api';
import { me, SITE_A_ID, STUDENT_ID } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { notification, notificationPage } from '@/test/notification-fixtures';

vi.mock('next/navigation', () => ({
  usePathname: () => '/portal',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
}));
const { NotificationsList } = await import('./notifications-list');
const { PortalNotificationsBell } = await import('@/components/shell/notifications-bell');

const NEW = notification();
const OLD = notification({
  id: '0190a000-0000-7000-8000-0000000000b2',
  type: 'SYSTEM',
  title: 'Aviso general',
  body: 'Mañana no hay clases por mantenimiento.',
  data: null,
  readAt: '2026-11-10T15:00:00.000Z',
  createdAt: '2026-11-10T14:00:00.000Z',
});
const NO_LINK = notification({
  id: '0190a000-0000-7000-8000-0000000000b3',
  type: 'CLASS_CANCELLED',
  title: 'Clase cancelada',
  body: 'La clase del 12/11 fue cancelada por lluvia.',
  data: { cancellationId: '0190a000-0000-7000-8000-0000000000c9' },
});

function api(call: ApiCall): Response {
  const [path, query = ''] = call.path.split('?');
  if (path === '/notifications/unread-count') return json({ unread: 2 });
  if (path === '/notifications' && call.method === 'GET') {
    const unreadOnly = new URLSearchParams(query).get('unread') === 'true';
    return json(notificationPage(unreadOnly ? [NEW, NO_LINK] : [NEW, NO_LINK, OLD], 2));
  }
  if (call.method === 'POST' && /^\/notifications\/(read-all|[^/]+\/read)$/.test(path ?? '')) {
    return noContent();
  }
  return problem(404, 'NOT_FOUND');
}

function renderWith(ui: ReactNode, role: 'SITE_ADMIN' | 'GUARDIAN' = 'SITE_ADMIN') {
  const calls = fakeApi(api);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SessionProvider me={me({ role, sites: role === 'GUARDIAN' ? [] : undefined })}>
        {ui}
      </SessionProvider>
    </QueryClientProvider>,
  );
  return calls;
}

afterEach(() => {
  resetListState();
  cleanup();
  vi.unstubAllGlobals();
});

describe('NotificationsList (admin)', () => {
  const scope = { area: 'admin', siteId: SITE_A_ID } as const;

  it('lists the real notices with the site header, links and unread marks', async () => {
    const calls = renderWith(
      <NotificationsList scope={scope} title="Notificaciones" description="d" />,
    );
    expect(await screen.findByText('Asistencia registrada')).toBeTruthy();
    expect(screen.queryByText(/Datos de ejemplo/)).toBeNull();
    const list = calls.find((c) => c.path.startsWith('/notifications?'));
    expect(list?.path).toBe('/notifications?page=1&pageSize=20');
    expect(list?.headers['x-site-id']).toBe(SITE_A_ID);
    expect(screen.getByRole('link', { name: /Ver detalle/ }).getAttribute('href')).toBe(
      `/admin/alumnos/ficha?id=${STUDENT_ID}`,
    );
    // Two unread (two buttons), the read one has none.
    expect(screen.getAllByRole('button', { name: 'Marcar como leída' })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Sin leer (2)' })).toBeTruthy();
  });

  it('marks one and all as read with POSTs and filters unread', async () => {
    const calls = renderWith(
      <NotificationsList scope={scope} title="Notificaciones" description="d" />,
    );
    const [first] = await screen.findAllByRole('button', { name: 'Marcar como leída' });
    if (first) fireEvent.click(first);
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === 'POST' && c.path === `/notifications/${NEW.id}/read`),
      ).toBe(true),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Marcar todas como leídas' }));
    await waitFor(() => {
      const all = calls.find((c) => c.path === '/notifications/read-all');
      expect(all?.method).toBe('POST');
      expect(all?.headers['x-site-id']).toBe(SITE_A_ID);
    });
    fireEvent.click(screen.getByRole('button', { name: /^Sin leer/ }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/notifications?page=1&pageSize=20&unread=true')).toBe(
        true,
      ),
    );
  });
});

describe('Portal notifications', () => {
  it('lists the family notices without x-site-id, linking to the child page', async () => {
    const calls = renderWith(
      <NotificationsList scope={{ area: 'portal' }} title="Notificaciones" description="d" />,
      'GUARDIAN',
    );
    expect(await screen.findByText('Asistencia registrada')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Ver detalle/ }).getAttribute('href')).toBe(
      `/portal/alumno?id=${STUDENT_ID}`,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Marcar todas como leídas' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/notifications/read-all')).toBe(true));
    expect(calls.every((c) => c.headers['x-site-id'] === undefined)).toBe(true);
  });

  it('bell: badge from unread-count; the latest five only when opened', async () => {
    const calls = renderWith(<PortalNotificationsBell />, 'GUARDIAN');
    const bell = await screen.findByRole('button', { name: 'Notificaciones: 2 sin leer' });
    expect(calls.some((c) => c.path.startsWith('/notifications?'))).toBe(false);
    fireEvent.click(bell);
    const popover = await screen.findByRole('dialog', { name: 'Notificaciones recientes' });
    expect(await within(popover).findByText('Clase cancelada')).toBeTruthy();
    expect(calls.some((c) => c.path === '/notifications?page=1&pageSize=5')).toBe(true);
    // A notice with a destination is a link; one without marks as read on click.
    expect(
      within(popover)
        .getByRole('link', { name: /Asistencia registrada/ })
        .getAttribute('href'),
    ).toBe(`/portal/alumno?id=${STUDENT_ID}`);
    fireEvent.click(within(popover).getByRole('button', { name: /Clase cancelada/ }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === `/notifications/${NO_LINK.id}/read`)).toBe(true),
    );
    expect(within(popover).getByRole('link', { name: 'Ver todas' }).getAttribute('href')).toBe(
      '/portal/notificaciones',
    );
    expect(calls.every((c) => c.headers['x-site-id'] === undefined)).toBe(true);
  });
});
