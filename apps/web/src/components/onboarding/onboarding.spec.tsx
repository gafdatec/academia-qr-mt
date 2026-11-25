// @vitest-environment happy-dom
import type { MeResponse, OnboardingStateDto, UserRole } from '@alq/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '@/lib/auth/session-context';
import { type ApiCall, fakeApi, json } from '@/test/fake-api';
import { me } from '@/test/fixtures';
import { openMenuItem } from '@/test/render-admin';

let pathname = '/admin/alumnos';
const push = vi.fn();
vi.mock('next/navigation', () => ({ usePathname: () => pathname, useRouter: () => ({ push }) }));

const runTour = vi.fn((_options: unknown) => () => undefined);
/** Options of the n-th guide started (title, steps). */
const started = (n = 0) =>
  (runTour.mock.calls[n]?.[0] ?? { title: '', steps: [] }) as {
    title: string;
    steps: { title: string }[];
  };
vi.mock('@/lib/onboarding/tour-runner', () => ({ runTour }));
// The screen "settles" at once (no polling in tests).
vi.mock('@/lib/onboarding/tour-steps', async (original) => {
  const real = await original<typeof import('@/lib/onboarding/tour-steps')>();
  return {
    ...real,
    waitForSteps: (resolve: () => unknown[]) => Promise.resolve(resolve()),
    // happy-dom has no layout: every anchor in the document counts as visible.
    resolveSteps: (...args: Parameters<typeof real.resolveSteps>) =>
      real.resolveSteps(args[0], args[1], (name) =>
        document.querySelector(`[data-tour="${name}"]`),
      ),
  };
});

const { OnboardingProvider } = await import('./onboarding-provider');
const { OnboardingLayer } = await import('./onboarding-layer');
const { HelpMenu } = await import('./help-menu');
const { GettingStarted } = await import('./getting-started');
const { hintText } = await import('./guide-hint');

function state(over: Partial<OnboardingStateDto> = {}): OnboardingStateDto {
  return {
    welcome: 'PENDING',
    tours: [
      { key: 'admin.overview', version: 1, status: 'PENDING', step: 0 },
      { key: 'admin.students', version: 1, status: 'PENDING', step: 0 },
    ],
    checklist: {
      dismissed: false,
      items: [
        { id: 'overview', done: true },
        { id: 'fee-plans', done: true },
        { id: 'groups', done: false },
        { id: 'students', done: false },
      ],
    },
    ...over,
  };
}

function renderShell(
  data: OnboardingStateDto,
  { role = 'SITE_ADMIN' as UserRole, paused = false, enabled = true } = {},
) {
  const user: MeResponse = me({ role });
  const calls = fakeApi((call: ApiCall) =>
    call.method === 'GET'
      ? json(data)
      : json(
          call.method === 'PUT'
            ? { ...(call.body as object), key: call.path.split('/').pop(), version: 1 }
            : data,
        ),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SessionProvider me={user}>
        <OnboardingProvider me={user} enabled={enabled}>
          <header>
            <HelpMenu />
          </header>
          <main>
            <h1 data-tour="page-header">Alumnos</h1>
            <GettingStarted />
            <OnboardingLayer paused={paused} />
          </main>
        </OnboardingProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return calls;
}

const writes = (calls: ApiCall[]) =>
  calls
    .filter((c) => c.method !== 'GET')
    .map((c) => ({ method: c.method, path: c.path, body: c.body }));

// Reduced motion: GSAP gives the final state at once (and the reduced branch is covered).
const realMatchMedia = window.matchMedia;
beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes(': reduce'),
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.matchMedia = realMatchMedia;
  runTour.mockClear();
  push.mockClear();
  pathname = '/admin/alumnos';
});

describe('F25 · welcome', () => {
  it('greets a new user with the features of the role; "Ahora no" dismisses it', async () => {
    const calls = renderShell(state());
    const dialog = await screen.findByTestId('onboarding-welcome');
    expect(
      within(dialog).getByRole('heading', { name: 'Te damos la bienvenida, Ana' }),
    ).toBeTruthy();
    expect(within(dialog).getByText('Asistencia con QR')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ahora no' }));
    await waitFor(() =>
      expect(writes(calls)).toEqual([
        {
          method: 'PUT',
          path: '/onboarding/tours/welcome',
          body: { status: 'DISMISSED', step: 0 },
        },
      ]),
    );
  });

  it('"Empezar recorrido" opens the panel and runs the overview there', async () => {
    const calls = renderShell(state());
    fireEvent.click(await screen.findByRole('button', { name: 'Empezar recorrido' }));
    expect(push).toHaveBeenCalledWith('/admin');
    await waitFor(() =>
      expect(writes(calls)[0]).toMatchObject({ body: { status: 'COMPLETED', step: 0 } }),
    );
    cleanup();

    pathname = '/admin';
    renderShell(state());
    fireEvent.click(await screen.findByRole('button', { name: 'Empezar recorrido' }));
    await waitFor(() => expect(runTour).toHaveBeenCalledTimes(1));
    const options = started();
    expect(options.title).toBe('Recorrido general');
    expect(options.steps[0]?.title).toMatch(/^Bienvenido al sistema de /);
  });

  it('families get their own welcome', async () => {
    pathname = '/portal';
    renderShell(state({ tours: [], checklist: { dismissed: false, items: [] } }), {
      role: 'GUARDIAN',
    });
    expect(await screen.findByText('El código QR de tus hijos')).toBeTruthy();
  });

  it('waits while paused (plan status loading, legal dialog) and never runs offline', async () => {
    const calls = renderShell(state(), { paused: true });
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(screen.queryByTestId('onboarding-welcome')).toBeNull();
    cleanup();

    const offline = renderShell(state(), { enabled: false });
    await new Promise((r) => setTimeout(r, 50));
    expect(offline).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Ayuda y guías' })).toBeNull();
  });
});

describe('F25 · hint of the screen', () => {
  it('offers the guide of a screen never seen; the X dismisses it for good', async () => {
    const calls = renderShell(state({ welcome: 'DISMISSED' }));
    const hint = await screen.findByTestId('onboarding-hint', {}, { timeout: 3_000 });
    expect(hint.textContent).toContain('¿Primera vez en Alumnos?');
    fireEvent.click(within(hint).getByRole('button', { name: 'Ahora no' }));
    await waitFor(() =>
      expect(writes(calls)).toContainEqual({
        method: 'PUT',
        path: '/onboarding/tours/admin.students',
        body: { status: 'DISMISSED', step: 0 },
      }),
    );
  });

  it('says what the guide covers for the role', () => {
    expect(hintText('portal.home', 'GUARDIAN').text).toContain('de tus hijos');
    expect(hintText('portal.home', 'STUDENT').text).toContain('Tu QR');
  });
});

describe('F25 · "Primeros pasos" and the help menu', () => {
  it('shows the progress, the next step with its screen and guide, and hides', async () => {
    const calls = renderShell(state({ welcome: 'COMPLETED' }));
    const card = await screen.findByRole('region', { name: 'Primeros pasos' });
    expect(card.textContent).toContain('2 de 4 completados');
    expect(within(card).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('2');
    expect(
      within(card)
        .getByRole('link', { name: /Ir ahora/ })
        .getAttribute('href'),
    ).toBe('/admin/grupos');
    fireEvent.click(within(card).getByRole('button', { name: 'Ocultar primeros pasos' }));
    await waitFor(() =>
      expect(writes(calls)).toContainEqual({
        method: 'PUT',
        path: '/onboarding/tours/checklist',
        body: { status: 'DISMISSED', step: 0 },
      }),
    );
  });

  it('celebrates when everything is done', async () => {
    const done = state().checklist.items.map((item) => ({ ...item, done: true }));
    renderShell(state({ welcome: 'COMPLETED', checklist: { dismissed: false, items: done } }));
    expect(await screen.findByRole('heading', { name: '¡Todo listo!' })).toBeTruthy();
  });

  it('runs the guide of this screen and restarts every guide', async () => {
    const calls = renderShell(state({ welcome: 'COMPLETED' }));
    await openMenuItem('Ayuda y guías', 'Guía de esta pantalla');
    await waitFor(() => expect(runTour).toHaveBeenCalledTimes(1));
    expect(started().title).toBe('Alumnos');

    await openMenuItem('Ayuda y guías', 'Reiniciar las guías');
    await waitFor(() =>
      expect(writes(calls)).toContainEqual({
        method: 'POST',
        path: '/onboarding/reset',
        body: undefined,
      }),
    );
  });
});
