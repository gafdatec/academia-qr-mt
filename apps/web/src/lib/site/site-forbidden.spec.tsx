// @vitest-environment happy-dom
import type { MeResponse } from '@alq/shared';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { makeQueryClient } from '@/lib/query-client';
import { queryKeys } from '@/lib/query-keys';
import { me as fixtureMe, SITE_A_ID, SITE_B_ID } from '@/test/fixtures';
import { ActiveSiteProvider, useActiveSite } from './site-context';
import { siteLabel, storeSite } from './site-selection';

const A = { id: SITE_A_ID, code: 'LIM-01', name: 'Lima Centro' };
const B = { id: SITE_B_ID, code: 'LIM-02', name: 'San Borja' };

function Probe({ me }: { me: MeResponse }) {
  const { siteId } = useActiveSite();
  return <output data-testid="site">{siteLabel(me, siteId)}</output>;
}

/** A site-scoped query that the API refuses, next to the `/me` query of the AuthGate. */
function Failing({ meFetch }: { meFetch: () => Promise<MeResponse> }) {
  useQuery({
    queryKey: ['dashboard', SITE_B_ID, '2026-11-09'],
    queryFn: () => Promise.reject(new ApiError(403, 'SITE_FORBIDDEN')),
  });
  useQuery({ queryKey: queryKeys.me, queryFn: meFetch });
  return null;
}

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});

/** F2 audit carry-over: a site removed or unassigned while selected. */
describe('403 SITE_FORBIDDEN', () => {
  it('has a Spanish message for the screen', () => {
    expect(errorMessage(new ApiError(403, 'SITE_FORBIDDEN'))).toBe('No tienes acceso a ese local.');
  });

  it('makes the query client re-read /me', async () => {
    const client = makeQueryClient();
    const meFetch = vi.fn(async () => fixtureMe());
    await client.prefetchQuery({ queryKey: queryKeys.me, queryFn: meFetch });
    expect(meFetch).toHaveBeenCalledTimes(1);

    render(
      <QueryClientProvider client={client}>
        <Failing meFetch={meFetch} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(meFetch).toHaveBeenCalledTimes(2));
  });

  it('falls back to "Todos los locales" once /me no longer lists the site', () => {
    const before = fixtureMe({ sites: [A, B] });
    storeSite(before.id, B.id);
    const view = render(
      <ActiveSiteProvider me={before}>
        <Probe me={before} />
      </ActiveSiteProvider>,
    );
    expect(screen.getByTestId('site').textContent).toBe('San Borja');

    const after = fixtureMe({ sites: [A, { ...B, id: '0190a000-0000-7000-8000-0000000000ff' }] });
    view.rerender(
      <ActiveSiteProvider me={after}>
        <Probe me={after} />
      </ActiveSiteProvider>,
    );
    expect(screen.getByTestId('site').textContent).toBe('Todos los locales');
  });
});
