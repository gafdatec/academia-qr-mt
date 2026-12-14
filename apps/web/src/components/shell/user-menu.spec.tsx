// @vitest-environment happy-dom
import type { MeResponse } from '@alq/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, json } from '@/test/fake-api';
import { me } from '@/test/fixtures';

vi.mock('next/navigation', () => ({
  usePathname: () => '/admin',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
}));
const { UserMenu } = await import('./user-menu');
const { OfflineProvider } = await import('@/lib/offline/offline-context');
const { SessionProvider } = await import('@/lib/auth/session-context');
const { THEME_STORAGE_KEY } = await import('@/lib/theme/theme');
const { resetInstallCapture, startInstallCapture } = await import('@/lib/pwa/install');

function renderMenu(user: MeResponse) {
  fakeApi(() => json({}));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SessionProvider me={user}>
        <OfflineProvider me={user}>
          <UserMenu me={user} />
        </OfflineProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
}

async function openMenu() {
  fireEvent.keyDown(screen.getByRole('button', { name: /menú de la cuenta/ }), { key: 'Enter' });
  return screen.findByRole('menu');
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe('UserMenu (F12)', () => {
  it('the trigger name contains the visible name and role (WCAG 2.5.3)', () => {
    renderMenu(me({ role: 'SITE_ADMIN', firstName: 'Ana', lastName: 'Pérez' }));
    const trigger = screen.getByRole('button', { name: /menú de la cuenta/ });
    expect(trigger.getAttribute('aria-label')).toBeNull();
    expect(trigger.textContent).toContain('Ana');
    expect(trigger.textContent).toContain('Administrador de local');
  });

  it('offers the three themes and stores the choice in this browser only', async () => {
    renderMenu(me());
    await openMenu();
    const options = screen.getAllByRole('menuitemradio').map((item) => item.textContent?.trim());
    expect(options).toEqual(['Según el dispositivo', 'Claro', 'Oscuro']);
    expect(
      screen
        .getByRole('menuitemradio', { name: 'Según el dispositivo' })
        .getAttribute('aria-checked'),
    ).toBe('true');

    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Oscuro' }));
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(screen.getByRole('menuitemradio', { name: 'Oscuro' }).getAttribute('aria-checked')).toBe(
      'true',
    );

    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Según el dispositivo' }));
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it('F38: "Instalar app" only when the browser can install it', async () => {
    const stop = startInstallCapture(window);
    try {
      renderMenu(me());
      await openMenu();
      expect(screen.queryByRole('menuitem', { name: 'Instalar app' })).toBeNull();
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

      const event = new Event('beforeinstallprompt', { cancelable: true });
      const prompt = vi.fn(async () => undefined);
      Object.assign(event, { prompt, userChoice: Promise.resolve({ outcome: 'dismissed' }) });
      act(() => {
        window.dispatchEvent(event);
      });
      await openMenu();
      await act(async () => {
        fireEvent.click(screen.getByRole('menuitem', { name: 'Instalar app' }));
      });
      expect(prompt).toHaveBeenCalledTimes(1);
    } finally {
      stop();
      resetInstallCapture();
    }
  });
});
