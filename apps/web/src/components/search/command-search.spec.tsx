// @vitest-environment happy-dom
import { type SearchHit, SITE_HEADER } from '@alq/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ApiCall, fakeApi, json, problem } from '@/test/fake-api';
import { me, SITE_A_ID } from '@/test/fixtures';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/admin',
}));
const { CommandSearch, isSearchShortcut } = await import('./command-search');
const { Highlight } = await import('@/components/highlight');
const { SessionProvider } = await import('@/lib/auth/session-context');
const { ActiveSiteProvider } = await import('@/lib/site/site-context');

const ME = me({ role: 'SITE_ADMIN' });

const hit = (i: number, over: Partial<SearchHit> = {}): SearchHit => ({
  kind: 'student',
  id: `0190a000-0000-7000-8000-0000000001${String(i).padStart(2, '0')}`,
  fullName: `Alumno ${i} Quispe`,
  document: `7123456${i % 10}`,
  detail: 'Sub-11 · Lima Centro',
  active: true,
  overdue: false,
  ...over,
});
const MATEO = hit(1, { fullName: 'Mateo Quispe', document: '71234567', overdue: true });
const ROSA = hit(9, {
  kind: 'guardian',
  id: '0190a000-0000-7000-8000-0000000000f1',
  fullName: 'Rosa Huamán',
  detail: 'Apoderado de Mateo',
});
const MANY = Array.from({ length: 12 }, (_, i) => hit(i + 2));

function api(call: ApiCall): Response {
  const [path, query = ''] = call.path.split('?');
  if (path !== '/search') return problem(404, 'NOT_FOUND');
  const q = new URLSearchParams(query).get('q') ?? '';
  if (q === '71234567') return json({ items: [MATEO], total: 1 });
  if (q === 'mateo') return json({ items: [MATEO, ROSA], total: 2 });
  if (q === 'quispe') return json({ items: MANY, total: 30 });
  if (q === 'boom') return problem(429, 'RATE_LIMITED');
  return json({ items: [], total: 0 });
}

function renderSearch() {
  const calls = fakeApi(api);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SessionProvider me={ME}>
        <ActiveSiteProvider me={ME}>
          <CommandSearch />
        </ActiveSiteProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return calls;
}

const box = () => screen.getByRole('combobox', { name: 'Buscar alumno o apoderado' });
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const pressCtrlK = () =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
  });

afterEach(() => {
  cleanup();
  push.mockReset();
  vi.unstubAllGlobals();
});

describe('isSearchShortcut', () => {
  it('Ctrl+K and ⌘K, never with Alt or Shift', () => {
    const key = { key: 'k', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
    expect(isSearchShortcut({ ...key, ctrlKey: true })).toBe(true);
    expect(isSearchShortcut({ ...key, metaKey: true, key: 'K' })).toBe(true);
    expect(isSearchShortcut({ ...key, ctrlKey: true, shiftKey: true })).toBe(false);
    expect(isSearchShortcut({ ...key, ctrlKey: true, altKey: true })).toBe(false);
    expect(isSearchShortcut(key)).toBe(false);
  });
});

describe('CommandSearch (top bar, GET /search)', () => {
  it('opens with the button and with Ctrl+K, focused on the box; Ctrl+K again closes it', async () => {
    renderSearch();
    const trigger = screen.getByRole('button', { name: /Buscar alumno o apoderado/ });
    expect(trigger.getAttribute('aria-keyshortcuts')).toBe('Control+K Meta+K');
    expect(trigger.getAttribute('data-tour')).toBe('search');
    fireEvent.click(trigger);
    await waitFor(() => expect(document.activeElement).toBe(box()));
    pressCtrlK();
    await waitFor(() => expect(screen.queryByRole('combobox')).toBeNull());
    pressCtrlK();
    expect(await screen.findByRole('combobox')).toBeTruthy();
  });

  it('waits for 2 characters before calling the API', async () => {
    const calls = renderSearch();
    pressCtrlK();
    await screen.findByRole('combobox');
    type('q');
    expect(screen.getByText('Escribe al menos 2 caracteres para buscar.')).toBeTruthy();
    expect(calls.filter((c) => c.path.startsWith('/search'))).toHaveLength(0);
  });

  it('finds by DNI with the active site header, highlights, and Enter opens the record', async () => {
    const calls = renderSearch();
    pressCtrlK();
    await screen.findByRole('combobox');
    type('71234567');
    expect(await screen.findByText('71234567', { selector: 'mark' })).toBeTruthy();
    expect(screen.getByText('Deuda vencida')).toBeTruthy();
    const option = screen.getByRole('option', { name: /Mateo Quispe/ });
    expect(option.getAttribute('aria-selected')).toBe('true');
    expect(box().getAttribute('aria-activedescendant')).toBe(option.id);
    const call = calls.find((c) => c.path.startsWith('/search'));
    expect(call?.path).toBe('/search?q=71234567&kind=all&status=active');
    expect(call?.headers[SITE_HEADER]).toBe(SITE_A_ID);
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith(`/admin/alumnos/ficha?id=${MATEO.id}`);
    await waitFor(() => expect(screen.queryByRole('combobox')).toBeNull());
  });

  it('↑ ↓ move through the results (wrapping) and a click opens a guardian', async () => {
    renderSearch();
    pressCtrlK();
    await screen.findByRole('combobox');
    type('mateo');
    await screen.findByRole('option', { name: /Rosa Huamán/ });
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: /Rosa Huamán/ }).getAttribute('aria-selected')).toBe(
      'true',
    );
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: /Mateo Quispe/ }).getAttribute('aria-selected')).toBe(
      'true',
    );
    fireEvent.keyDown(box(), { key: 'ArrowUp' });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).toHaveBeenLastCalledWith(
      '/admin/apoderados/ficha?id=0190a000-0000-7000-8000-0000000000f1',
    );
  });

  it('sends the kind and status filters and says when there are more results', async () => {
    const calls = renderSearch();
    pressCtrlK();
    await screen.findByRole('combobox');
    fireEvent.click(screen.getByLabelText('Apoderados'));
    fireEvent.click(screen.getByLabelText('Solo activos'));
    type('rosa');
    await screen.findByText(/No encontramos coincidencias/);
    expect(calls.at(-1)?.path).toBe('/search?q=rosa&kind=guardians&status=all');
    type('quispe');
    expect(await screen.findByText(/Mostrando 12 de 30/)).toBeTruthy();
    expect(screen.getAllByRole('option')).toHaveLength(12);
  });

  it('shows API errors in Spanish and treats typed markup as text', async () => {
    renderSearch();
    pressCtrlK();
    await screen.findByRole('combobox');
    type('boom');
    expect(await screen.findByRole('alert')).toBeTruthy();
    type('<script>alert(1)</script><img src=x onerror=alert(1)>');
    expect(await screen.findByText(/No encontramos coincidencias/)).toBeTruthy();
    expect(document.querySelector('script, img[onerror]')).toBeNull();
  });

  it('clears the text when it closes', async () => {
    renderSearch();
    pressCtrlK();
    await screen.findByRole('combobox');
    type('mateo');
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar búsqueda' }));
    await waitFor(() => expect(screen.queryByRole('combobox')).toBeNull());
    pressCtrlK();
    expect(((await screen.findByRole('combobox')) as HTMLInputElement).value).toBe('');
  });
});

describe('Highlight', () => {
  it('renders HTML-looking names and queries as text inside <mark>', () => {
    const { container } = render(
      <Highlight text="<script>alert(1)</script> Ana" query="<script>" />,
    );
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toBe('<script>alert(1)</script> Ana');
    expect(container.querySelector('mark')?.textContent).toBe('script'); // words match, symbols are text
  });
});
