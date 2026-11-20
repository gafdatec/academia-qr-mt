import type { MeResponse } from '@alq/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SessionProvider } from '@/lib/auth/session-context';
import { ActiveSiteProvider } from '@/lib/site/site-context';
import { type ApiCall, fakeApi } from './fake-api';

/** Renders an admin screen with the session, the active site and a fresh query client. */
export function renderAdmin(
  me: MeResponse,
  ui: ReactNode,
  handler: (call: ApiCall) => Response | Promise<Response>,
): ApiCall[] {
  const calls = fakeApi(handler);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SessionProvider me={me}>
        <ActiveSiteProvider me={me}>{ui}</ActiveSiteProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return calls;
}

/** Types into the input labelled `label` (inside `container` when given). */
export function typeInto(label: string | RegExp, value: string, container?: HTMLElement) {
  const scope = container ? within(container) : screen;
  fireEvent.input(scope.getByLabelText(label), { target: { value } });
}

/** Opens a Radix dropdown (pointer events are not simulated) and picks an item. */
export async function openMenuItem(trigger: string, item: string) {
  fireEvent.keyDown(await screen.findByRole('button', { name: trigger }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}
