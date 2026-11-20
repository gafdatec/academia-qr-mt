// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, json, problem } from '@/test/fake-api';
import { me } from '@/test/fixtures';

const replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));
const { default: AppStartPage } = await import('./page');

function renderStart() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AppStartPage />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockReset();
});

describe('/inicio (start page of the installed app)', () => {
  it('site admin → scanner', async () => {
    fakeApi(() => json(me({ role: 'SITE_ADMIN' })));
    renderStart();
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin/escaner'));
  });

  it('guardian → QR of the children', async () => {
    fakeApi(() => json(me({ role: 'GUARDIAN' })));
    renderStart();
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/portal/qr'));
  });

  it('no session → login page', async () => {
    fakeApi(() => problem(401, 'UNAUTHENTICATED'));
    renderStart();
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/ingresar'));
  });

  it('no connection and no session copy on this phone → offline page (not a useless login)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    renderStart();
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/~offline'));
  });
});
