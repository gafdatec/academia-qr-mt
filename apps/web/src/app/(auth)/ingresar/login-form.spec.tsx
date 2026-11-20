// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));
const setSearch = (query: Record<string, string>) =>
  window.history.replaceState(null, '', `/ingresar?${new URLSearchParams(query)}`);
const { LoginForm } = await import('./login-form');

function renderForm() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <LoginForm />
    </QueryClientProvider>,
  );
}

function fill(username: string, password: string) {
  fireEvent.input(screen.getByLabelText('Usuario'), { target: { value: username } });
  fireEvent.input(screen.getByLabelText('Contraseña'), { target: { value: password } });
  fireEvent.submit(
    screen.getByRole('button', { name: 'Ingresar' }).closest('form') as HTMLFormElement,
  );
}

const ME = {
  id: 'u1',
  username: 'admin@alq.test',
  role: 'SITE_ADMIN',
  firstName: 'Ana',
  lastName: 'Pérez',
  email: 'admin@alq.test',
  mustChangePassword: false,
  sites: [],
};

beforeEach(() => {
  replace.mockReset();
  setSearch({});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('LoginForm', () => {
  it('shows Spanish validation errors without calling the API', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderForm();
    fill('', '');
    expect(await screen.findByText('Ingresa tu usuario.')).toBeTruthy();
    expect(screen.getByText('Ingresa tu contraseña.')).toBeTruthy();
    expect(screen.getByLabelText('Usuario').getAttribute('aria-invalid')).toBe('true');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the lockout policy on bad credentials and clears the password', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ type: 'x', title: 'x', status: 401, code: 'INVALID_CREDENTIALS' }),
            { status: 401, headers: { 'content-type': 'application/problem+json' } },
          ),
      ),
    );
    renderForm();
    fill('admin@alq.test', 'wrong-password');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Usuario o contraseña incorrectos.');
    expect(alert.textContent).toContain('5 intentos fallidos');
    await waitFor(() =>
      expect((screen.getByLabelText('Contraseña') as HTMLInputElement).value).toBe(''),
    );
    expect(replace).not.toHaveBeenCalled();
  });

  it('logs in and goes to a safe next path (or the forced password change)', async () => {
    const fetchMock = vi.fn(
      async (_url: string, _init: RequestInit) =>
        new Response(JSON.stringify(ME), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    setSearch({ next: '/admin/alumnos' });
    renderForm();
    fill('  Admin@ALQ.test ', 'Clave-Correcta-1');
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin/alumnos'));
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1].body))).toEqual({
      username: 'Admin@ALQ.test',
      password: 'Clave-Correcta-1',
    });

    cleanup();
    replace.mockReset();
    fetchMock.mockImplementation(
      async () =>
        new Response(JSON.stringify({ ...ME, mustChangePassword: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );
    setSearch({ next: 'https://evil.example' });
    renderForm();
    fill('admin@alq.test', 'Temporal-123');
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/cambiar-contrasena?next=%2Fadmin'));
  });
});
