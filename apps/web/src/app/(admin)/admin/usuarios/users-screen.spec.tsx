// @vitest-environment happy-dom
import type { MeResponse } from '@alq/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '@/lib/auth/session-context';
import { type ApiCall, fakeApi, json, page, problem } from '@/test/fake-api';
import { me, SITE_A_ID, site, user } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { availableActions } from './user-row';
import { UsersScreen } from './users-screen';

const ME = me();
const SELF = user({
  id: ME.id,
  username: ME.username,
  email: ME.email,
  role: 'SYSTEM_ADMIN',
  firstName: 'Ana',
  lastName: 'Pérez',
  sites: [],
});
const LUIS = user();
const PARENT = user({
  id: '0190a000-0000-7000-8000-0000000000d1',
  username: '40123456',
  email: null,
  role: 'GUARDIAN',
  firstName: 'Rosa',
  lastName: 'Huamán',
  sites: [],
});
const TEMP = 'Kp7mQ2xV9tRz4wNb';

function base(call: ApiCall): Response {
  if (call.path.startsWith('/users?')) return json(page([SELF, LUIS, PARENT]));
  if (call.path.startsWith('/sites?')) return json(page([site()]));
  return problem(404, 'NOT_FOUND');
}

function renderScreen(
  user: MeResponse,
  handler: (call: ApiCall) => Response | Promise<Response> = base,
) {
  const calls = fakeApi(handler);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SessionProvider me={user}>
        <UsersScreen />
      </SessionProvider>
    </QueryClientProvider>,
  );
  return calls;
}

const type = (label: string, value: string) =>
  fireEvent.input(screen.getByLabelText(label), { target: { value } });

async function openAction(name: string, action: string) {
  const trigger = await screen.findByRole('button', { name: `Acciones para ${name}` });
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: action }));
}

afterEach(() => {
  resetListState();
  cleanup();
  vi.unstubAllGlobals();
});

describe('availableActions', () => {
  it('protects the own account and family accounts like the API does', () => {
    expect(availableActions(SELF, true)).toEqual(['edit']);
    expect(availableActions(LUIS, false)).toEqual(['edit', 'reset-password', 'delete']);
    expect(availableActions(PARENT, false)).toEqual(['edit', 'reset-password']);
    expect(availableActions(user({ status: 'LOCKED' }), false)).toContain('unlock');
    expect(availableActions(user({ deletedAt: '2026-11-08T10:00:00Z' }), false)).toEqual([
      'restore',
    ]);
  });
});

describe('UsersScreen', () => {
  it('blocks every role but SYSTEM_ADMIN without calling the API', () => {
    const calls = renderScreen(me({ role: 'GENERAL_ADMIN' }));
    expect(screen.getByText('Sin acceso')).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('creates a site admin and shows the temporary password once', async () => {
    const calls = renderScreen(ME, (call) =>
      call.method === 'POST'
        ? json(
            {
              user: user({ firstName: 'María', lastName: 'Rojas', username: 'maria@alq.pe' }),
              temporaryPassword: TEMP,
            },
            201,
          )
        : base(call),
    );
    expect(await screen.findByText('Luis Quispe')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Nuevo usuario/ }));
    const dialog = await screen.findByRole('dialog');
    type('Nombres', 'María');
    type('Apellidos', 'Rojas');
    type('Correo electrónico', ' Maria@ALQ.pe ');
    fireEvent.click(await within(dialog).findByLabelText(/LIM-01/));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Crear usuario' }));

    const password = await screen.findByLabelText('Contraseña temporal');
    expect(password.textContent).toBe(TEMP);
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toEqual({
      email: 'maria@alq.pe',
      firstName: 'María',
      lastName: 'Rojas',
      phone: null,
      role: 'SITE_ADMIN',
      siteIds: [SITE_A_ID],
    });

    fireEvent.click(screen.getByRole('button', { name: /Listo, ya la entregué/ }));
    await waitFor(() => expect(screen.queryByText(TEMP)).toBeNull());
    expect(await screen.findByText(/Se creó la cuenta de María Rojas/)).toBeTruthy();
  });

  it('marks a taken email on the email field', async () => {
    renderScreen(ME, (call) =>
      call.method === 'POST' ? problem(409, 'USER_ALREADY_EXISTS') : base(call),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Nuevo usuario/ }));
    const dialog = await screen.findByRole('dialog');
    type('Nombres', 'Luis');
    type('Apellidos', 'Quispe');
    type('Correo electrónico', 'luis@alq.test');
    fireEvent.click(await within(dialog).findByLabelText(/LIM-01/));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Crear usuario' }));
    await waitFor(() =>
      expect(within(dialog).getByLabelText('Correo electrónico').getAttribute('aria-invalid')).toBe(
        'true',
      ),
    );
  });

  it('on the own account hides role, status and sites', async () => {
    renderScreen(ME);
    await openAction('Ana Pérez', 'Editar');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText('Rol')).toBeNull();
    expect(within(dialog).queryByLabelText('Estado')).toBeNull();
    expect(within(dialog).getByText(/Es tu cuenta/)).toBeTruthy();
  });

  it('changes only the status of a family account', async () => {
    const calls = renderScreen(ME, (call) =>
      call.method === 'PATCH' ? json({ ...PARENT, status: 'INACTIVE' }) : base(call),
    );
    await openAction('Rosa Huamán', 'Editar');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText('Nombres')).toBeNull();
    fireEvent.change(within(dialog).getByLabelText('Acceso al portal'), {
      target: { value: 'INACTIVE' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText(/quedó inactiva/)).toBeTruthy();
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.path).toBe(`/users/${PARENT.id}`);
    expect(patch?.body).toEqual({ status: 'INACTIVE' });
  });

  it('resets a password after confirming and shows it once', async () => {
    const calls = renderScreen(ME, (call) =>
      call.method === 'POST' ? json({ temporaryPassword: TEMP }) : base(call),
    );
    await openAction('Luis Quispe', 'Restablecer contraseña');
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Generar contraseña temporal' }));
    expect((await screen.findByLabelText('Contraseña temporal')).textContent).toBe(TEMP);
    expect(screen.getByText('Usuario: luis@alq.test')).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.path).toBe(`/users/${LUIS.id}/reset-password`);
  });
});
