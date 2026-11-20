// @vitest-environment happy-dom
import type { MeResponse } from '@alq/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ApiCall, fakeApi, json, problem } from '@/test/fake-api';

vi.mock('next/navigation', () => ({
  usePathname: () => '/admin',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
}));
const { AdminShell } = await import('./admin-shell');
const { SessionProvider } = await import('@/lib/auth/session-context');
const { useActiveSite } = await import('@/lib/site/site-context');
const { resetSidebarMemory } = await import('@/lib/layout/sidebar');

const A = { id: '0190a000-0000-7000-8000-00000000000a', code: 'LIM-01', name: 'Lima Centro' };
const B = { id: '0190a000-0000-7000-8000-00000000000b', code: 'LIM-02', name: 'San Borja' };

const me = (over: Partial<MeResponse>): MeResponse => ({
  id: '0190a000-0000-7000-8000-000000000001',
  username: 'ana@alq.test',
  role: 'SITE_ADMIN',
  firstName: 'Ana',
  lastName: 'Pérez',
  email: 'ana@alq.test',
  mustChangePassword: false,
  sites: [A],
  ...over,
});

function ActiveSiteProbe() {
  const { siteId } = useActiveSite();
  return <output data-testid="site">{siteId ?? 'all'}</output>;
}

/** Unread badge per site scope: 2 in A, 1 in B, 3 overall (no `x-site-id`). */
function api(call: ApiCall): Response {
  if (call.path === '/notifications/unread-count') {
    const site = call.headers['x-site-id'];
    return json({ unread: site === A.id ? 2 : site === B.id ? 1 : 3 });
  }
  return problem(404, 'NOT_FOUND');
}

function renderShell(user: MeResponse) {
  const calls = fakeApi(api);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SessionProvider me={user}>
        <AdminShell me={user}>
          <ActiveSiteProbe />
        </AdminShell>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return calls;
}

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.localStorage.clear();
  resetSidebarMemory();
  vi.unstubAllGlobals();
});

describe('AdminShell', () => {
  it('shows a single-site admin its site (no selector) and only its sections', () => {
    renderShell(me({}));
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getAllByText('Lima Centro').length).toBeGreaterThan(0);
    expect(screen.getByTestId('site').textContent).toBe(A.id);
    const nav = screen.getByRole('navigation', { name: 'Secciones' });
    expect(within(nav).getByRole('link', { name: 'Panel' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(within(nav).queryByText('Usuarios')).toBeNull();
    // F6: the scanner is a real link now.
    expect(within(nav).getByRole('link', { name: 'Escáner QR' }).getAttribute('href')).toBe(
      '/admin/escaner',
    );
  });

  it('lets a system admin pick a site, remembers it per tab and falls back on unknown ids', () => {
    window.sessionStorage.setItem(`alq:site:${me({}).id}`, 'forged-id');
    renderShell(me({ role: 'SYSTEM_ADMIN', sites: [A, B] }));
    const select = screen.getByRole('combobox', { name: 'Local' }) as HTMLSelectElement;
    expect(screen.getByTestId('site').textContent).toBe('all');
    expect(Array.from(select.options).map((o) => o.text)).toEqual([
      'Todos los locales',
      'Lima Centro',
      'San Borja',
    ]);
    fireEvent.change(select, { target: { value: B.id } });
    expect(screen.getByTestId('site').textContent).toBe(B.id);
    expect(window.sessionStorage.getItem(`alq:site:${me({}).id}`)).toBe(B.id);
    const nav = screen.getByRole('navigation', { name: 'Secciones' });
    expect(within(nav).getByText('Usuarios')).toBeTruthy();
  });

  it('hides the scanner from the read-only general admin', () => {
    renderShell(me({ role: 'GENERAL_ADMIN', sites: [A, B] }));
    const nav = screen.getByRole('navigation', { name: 'Secciones' });
    expect(within(nav).queryByText('Escáner QR')).toBeNull();
    expect(within(nav).getByText('Auditoría')).toBeTruthy();
  });

  it('shows the unread count of the active site scope on the bell (real API, F10)', async () => {
    const calls = renderShell(me({ role: 'SYSTEM_ADMIN', sites: [A, B] }));
    expect(await screen.findByRole('button', { name: 'Notificaciones: 3 sin leer' })).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: 'Local' }), {
      target: { value: A.id },
    });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Notificaciones: 2 sin leer' })).toBeTruthy(),
    );
    const counts = calls.filter((c) => c.path === '/notifications/unread-count');
    expect(counts[0]?.headers['x-site-id']).toBeUndefined();
    expect(counts.at(-1)?.headers['x-site-id']).toBe(A.id);
    // The list is only asked for when the bell opens.
    expect(calls.some((c) => c.path.startsWith('/notifications?'))).toBe(false);
  });

  it('lists the email support view only for the system admin (F10)', () => {
    renderShell(me({ role: 'SYSTEM_ADMIN', sites: [A, B] }));
    const nav = screen.getByRole('navigation', { name: 'Secciones' });
    expect(within(nav).getByRole('link', { name: 'Correos' }).getAttribute('href')).toBe(
      '/admin/correos',
    );
    cleanup();
    renderShell(me({ role: 'GENERAL_ADMIN', sites: [A, B] }));
    expect(
      within(screen.getByRole('navigation', { name: 'Secciones' })).queryByText('Correos'),
    ).toBeNull();
  });
});

describe('AdminShell sidebar fold (F18)', () => {
  it('folds to icons keeping every link reachable by name, and remembers it', () => {
    renderShell(me({}));
    const aside = screen.getByRole('complementary', { name: 'Menú principal' });
    expect(aside.className).toContain('w-64');
    fireEvent.click(within(aside).getByRole('button', { name: 'Contraer menú' }));
    expect(aside.className).toContain('w-16');
    expect(window.localStorage.getItem('alq-sidebar')).toBe('collapsed');
    const nav = within(aside).getByRole('navigation', { name: 'Secciones' });
    const panel = within(nav).getByRole('link', { name: 'Panel' });
    expect(panel.getAttribute('title')).toBe('Panel');
    expect(panel.getAttribute('aria-current')).toBe('page');
    fireEvent.click(within(aside).getByRole('button', { name: 'Mostrar el menú completo' }));
    expect(aside.className).toContain('w-64');
    expect(window.localStorage.getItem('alq-sidebar')).toBeNull();
  });

  it('the phone drawer never shows the fold button', async () => {
    renderShell(me({}));
    fireEvent.click(screen.getByRole('button', { name: 'Abrir menú' }));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByRole('link', { name: 'Panel' })).toBeTruthy();
    expect(within(drawer).queryByRole('button', { name: /Contraer menú/ })).toBeNull();
  });
});
