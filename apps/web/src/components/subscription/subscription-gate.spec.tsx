// @vitest-environment happy-dom
import type { MeResponse } from '@alq/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/errors';
import { queryKeys } from '@/lib/query-keys';
import { fakeApi, json } from '@/test/fake-api';
import { me } from '@/test/fixtures';
import { subscriptionStatus } from '@/test/subscription-fixtures';

let pathname = '/admin';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
const { SubscriptionGate } = await import('./subscription-gate');
const { makeQueryClient } = await import('@/lib/query-client');

function renderGate(user: MeResponse, status: object, enabled = true) {
  const calls = fakeApi(() => json(status));
  const client = makeQueryClient();
  render(
    <QueryClientProvider client={client}>
      <SubscriptionGate me={user} enabled={enabled}>
        <p>Pantalla</p>
      </SubscriptionGate>
    </QueryClientProvider>,
  );
  return { calls, client };
}

const SUSPENDED = subscriptionStatus({
  state: 'SUSPENDED',
  reason: 'PAYMENT',
  accessUntil: '2026-11-20',
  daysLeft: -9,
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  pathname = '/admin';
});

describe('SubscriptionGate (F22)', () => {
  it('replaces every screen but "Mi plan" while suspended', async () => {
    renderGate(me({ role: 'SYSTEM_ADMIN', sites: [] }), SUSPENDED);
    expect(
      await screen.findByRole('heading', { name: 'El servicio está suspendido' }),
    ).toBeTruthy();
    expect(screen.queryByText('Pantalla')).toBeNull();
    expect(screen.getByText(/terminaron los días de gracia/)).toBeTruthy();
    expect(screen.getByText(/portal de las familias sigue funcionando/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ir a Mi plan' }).getAttribute('href')).toBe(
      '/admin/mi-plan',
    );
    cleanup();

    pathname = '/admin/mi-plan';
    renderGate(me({ role: 'SYSTEM_ADMIN', sites: [] }), SUSPENDED);
    expect(await screen.findByText('Pantalla')).toBeTruthy();
  });

  it('F33: an unpaid trial says the system is powered off today, not that families keep working', async () => {
    renderGate(
      me({ role: 'SYSTEM_ADMIN', sites: [] }),
      subscriptionStatus({
        state: 'SUSPENDED',
        reason: 'TRIAL_ENDED',
        plan: null,
        paidUntil: null,
        accessUntil: '2026-11-08',
        daysLeft: -1,
      }),
    );
    expect(await screen.findByText(/se borrarán el 24\/11\/2026/)).toBeTruthy();
    expect(
      screen.getByText(/Hoy se apaga el sistema: ni el personal ni las familias/),
    ).toBeTruthy();
    expect(screen.queryByText(/portal de las familias sigue funcionando/)).toBeNull();
  });

  it('tells the other staff roles to call the system admin', async () => {
    renderGate(me({ role: 'SITE_ADMIN' }), SUSPENDED);
    expect(await screen.findByText(/Avisa al administrador del sistema/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Ir a Mi plan' })).toBeNull();
  });

  it('shows one banner over the screen in grace', async () => {
    renderGate(
      me({ role: 'SITE_ADMIN' }),
      subscriptionStatus({ state: 'GRACE', paidUntil: '2026-11-20', accessUntil: '2026-11-27' }),
    );
    expect(await screen.findByText('Pantalla')).toBeTruthy();
    const banner = await screen.findByTestId('subscription-banner');
    expect(banner.textContent).toContain('Desde el 28/11/2026 el personal no podrá ingresar');
  });

  it('does not ask the server with the offline session', async () => {
    const { calls } = renderGate(me({ role: 'SITE_ADMIN' }), SUSPENDED, false);
    expect(await screen.findByText('Pantalla')).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('re-reads the status when any request answers 402 SUBSCRIPTION_SUSPENDED', async () => {
    const { client, calls } = renderGate(me({ role: 'SITE_ADMIN' }), subscriptionStatus());
    await waitFor(() => expect(calls).toHaveLength(1));
    await client
      .fetchQuery({
        queryKey: ['students', 'x'],
        queryFn: () => Promise.reject(new ApiError(402, 'SUBSCRIPTION_SUSPENDED')),
      })
      .catch(() => undefined);
    await waitFor(() => expect(calls.length).toBeGreaterThan(1));
    expect(calls.every((c) => c.path === '/subscription/status')).toBe(true);
    expect(client.getQueryState(queryKeys.subscription.status)).toBeTruthy();
  });
});
