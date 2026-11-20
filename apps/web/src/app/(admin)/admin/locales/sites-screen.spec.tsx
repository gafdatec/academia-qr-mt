// @vitest-environment happy-dom
import type { MeResponse, SiteDto } from '@alq/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '@/lib/auth/session-context';
import { type ApiCall, fakeApi, json, noContent, page, problem } from '@/test/fake-api';
import { me, SITE_B_ID, site } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { SitesScreen } from './sites-screen';

const A = site();
const B = site({
  id: SITE_B_ID,
  code: 'LIM-02',
  name: 'San Borja',
  latitude: null,
  longitude: null,
  mapsUrl: 'javascript:alert(1)',
});

function renderScreen(user: MeResponse, handler: (call: ApiCall) => Response | Promise<Response>) {
  const calls = fakeApi(handler);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SessionProvider me={user}>
        <SitesScreen />
      </SessionProvider>
    </QueryClientProvider>,
  );
  return calls;
}

const listOnly =
  (items: SiteDto[] = [A, B]) =>
  (call: ApiCall) =>
    call.method === 'GET' && call.path.startsWith('/sites?') ? json(page(items)) : noContent();

const type = (label: string | RegExp, value: string) =>
  fireEvent.input(screen.getByLabelText(label), { target: { value } });

afterEach(() => {
  resetListState();
  cleanup();
  vi.unstubAllGlobals();
});

describe('SitesScreen', () => {
  it('lets a site admin read only (no create, edit, delete or deleted filter)', async () => {
    const calls = renderScreen(me({ role: 'SITE_ADMIN' }), listOnly([A]));
    expect(await screen.findByText('Lima Centro')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Nuevo local/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Eliminar' })).toBeNull();
    expect(screen.queryByLabelText('Ver eliminados')).toBeNull();
    expect(calls[0]?.path).toBe('/sites?page=1&pageSize=25');
    expect(calls[0]?.headers['x-site-id']).toBeUndefined();
  });

  it('creates a site with an uppercase code and no status', async () => {
    const calls = renderScreen(me(), (call) => {
      if (call.method === 'POST') return json(site({ code: 'LIM-03', name: 'Miraflores' }), 201);
      return listOnly()(call);
    });
    fireEvent.click(await screen.findByRole('button', { name: /Nuevo local/ }));
    const dialog = await screen.findByRole('dialog');
    type('Código', ' lim-03');
    type('Nombre', 'Miraflores');
    type('Dirección', 'Jr. Real 456');
    type('Distrito', 'Miraflores');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Crear local' }));

    expect(await screen.findByText(/Se creó el local Miraflores \(LIM-03\)/)).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.path).toBe('/sites');
    expect(post?.body).toMatchObject({ code: 'LIM-03', name: 'Miraflores', province: 'Lima' });
    expect(post?.body).not.toHaveProperty('status');
  });

  it('F20: the form is in titled sections and the rules carry their unit inside the field', async () => {
    renderScreen(me(), listOnly());
    fireEvent.click(await screen.findByRole('button', { name: /Nuevo local/ }));
    const dialog = await screen.findByRole('dialog');
    for (const name of ['Datos del local', 'Ubicación', 'Contacto', 'Reglas del local']) {
      expect(within(dialog).getByRole('group', { name })).toBeTruthy();
    }
    const attendance = within(dialog).getByRole('group', { name: 'Asistencia' });
    const payments = within(dialog).getByRole('group', { name: 'Pagos y recuperaciones' });
    const unit = (label: string, group: HTMLElement) => {
      const ids = (within(group).getByLabelText(label).getAttribute('aria-describedby') ?? '')
        .split(' ')
        .filter(Boolean);
      return document.getElementById(ids[ids.length - 1] ?? '')?.textContent;
    };
    expect(unit('El ingreso abre antes', attendance)).toBe('min');
    expect(unit('Tolerancia de tardanza', attendance)).toBe('min');
    expect(within(attendance).getByLabelText(/Enviar un correo al apoderado/)).toBeTruthy();
    expect(unit('Gracia de pago', payments)).toBe('días');
    expect(unit('Aviso previo', payments)).toBe('días');
    expect(unit('Recuperaciones', payments)).toBe('días');
    // optional fields keep their accessible name and show the grey tag instead
    expect(within(dialog).getByLabelText('Referencia (opcional)')).toBeTruthy();
    expect(within(dialog).getAllByText('Opcional').length).toBe(6);
  });

  it('shows a taken code under the code field', async () => {
    renderScreen(me(), (call) =>
      call.method === 'POST' ? problem(409, 'SITE_CODE_TAKEN') : listOnly()(call),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Nuevo local/ }));
    const dialog = await screen.findByRole('dialog');
    type('Código', 'LIM-01');
    type('Nombre', 'Otro');
    type('Dirección', 'Jr. Real 456');
    type('Distrito', 'Miraflores');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Crear local' }));
    const code = await within(dialog).findByLabelText('Código');
    await waitFor(() => expect(code.getAttribute('aria-invalid')).toBe('true'));
    expect(
      within(dialog).getAllByText('Ya existe un local con ese código.').length,
    ).toBeGreaterThan(0);
  });

  it('closes an unchanged edit without calling the API', async () => {
    const calls = renderScreen(me(), listOnly());
    const [edit] = await screen.findAllByRole('button', { name: 'Editar' });
    if (edit) fireEvent.click(edit);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('explains why a site with active students cannot be deleted', async () => {
    renderScreen(me(), (call) =>
      call.method === 'DELETE' ? problem(409, 'SITE_HAS_ACTIVE_STUDENTS') : listOnly()(call),
    );
    const [remove] = await screen.findAllByRole('button', { name: 'Eliminar' });
    if (remove) fireEvent.click(remove);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Eliminar' }));
    expect(await within(dialog).findByText(/tiene alumnos activos/)).toBeTruthy();
  });

  it('never renders an unsafe stored maps link and loads the map only on demand', async () => {
    renderScreen(me(), listOnly());
    const [, viewB] = await screen.findAllByRole('button', { name: 'Ver detalle' });
    if (viewB) fireEvent.click(viewB);
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('link')).toBeNull();
    expect(within(dialog).getByText(/aún no tiene ubicación/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const [viewA] = screen.getAllByRole('button', { name: 'Ver detalle' });
    if (viewA) fireEvent.click(viewA);
    dialog = await screen.findByRole('dialog');
    expect(dialog.querySelector('iframe')).toBeNull();
    // happy-dom never loads iframes and prints "Iframe page loading is disabled": harmless.
    const google = within(dialog).getByRole('link', { name: /Google Maps/ });
    expect(google.getAttribute('rel')).toBe('noopener noreferrer');
    fireEvent.click(within(dialog).getByRole('button', { name: /Mostrar mapa/ }));
    const frame = dialog.querySelector('iframe');
    expect(frame?.getAttribute('src')).toMatch(
      /^https:\/\/www\.openstreetmap\.org\/export\/embed\.html\?/,
    );
    expect(frame?.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin');
    expect(frame?.getAttribute('referrerpolicy')).toBe('no-referrer');
  });
});
