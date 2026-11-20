// @vitest-environment happy-dom
import { GuardianUpdateSchema } from '@alq/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ApiCall, json, noContent, page, problem } from '@/test/fake-api';
import { GUARDIAN_ID, guardian, me, SITE_A_ID, STUDENT_ID } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { renderAdmin } from '@/test/render-admin';
import { GuardianRecordPage } from './ficha/guardian-record';
import { GuardiansScreen } from './guardians-screen';

const nav = vi.hoisted(() => ({ search: '', push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push }),
}));

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });
const ROSA = guardian();

function base(call: ApiCall): Response {
  if (call.path.startsWith('/guardians?')) return json(page([ROSA]));
  if (call.path === `/guardians/${GUARDIAN_ID}`) return json(ROSA);
  return problem(404, 'NOT_FOUND');
}

beforeEach(() => {
  nav.search = `id=${GUARDIAN_ID}`;
  nav.push.mockReset();
});
afterEach(() => {
  resetListState();
  cleanup();
  vi.unstubAllGlobals();
});

describe('GuardiansScreen', () => {
  it('lists the families of the active site; guardians are created from a student', async () => {
    const calls = renderAdmin(SITE_ADMIN, <GuardiansScreen />, base);
    const link = await screen.findByRole('link', { name: /Rosa Huamán/ });
    expect(link.getAttribute('href')).toBe(`/admin/apoderados/ficha?id=${GUARDIAN_ID}`);
    expect(screen.getByText('Hijos: Mateo')).toBeTruthy();
    expect(calls[0]?.path).toBe('/guardians?page=1&pageSize=25');
    expect(calls[0]?.headers['x-site-id']).toBe(SITE_A_ID);
    expect(screen.queryByRole('button', { name: /Nuevo/ })).toBeNull();
    expect(screen.getByText(/desde la ficha de su hijo/)).toBeTruthy();
  });
});

describe('F17 · guardians without the data consent', () => {
  const PENDING = guardian({ dataConsentAt: null, imageConsentAt: null });

  it('filters by "Autorización pendiente" (in the URL) and marks the row', async () => {
    const calls = renderAdmin(SITE_ADMIN, <GuardiansScreen />, (call) =>
      call.path.includes('consent=pending') ? json(page([PENDING])) : base(call),
    );
    await screen.findByRole('link', { name: /Rosa Huamán/ });
    expect(
      screen.queryByText('Autorización pendiente', { selector: '[data-slot="badge"]' }),
    ).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Autorización pendiente' }));
    await waitFor(() =>
      expect(calls.at(-1)?.path).toBe('/guardians?page=1&pageSize=25&consent=pending'),
    );
    expect(window.location.search).toBe('?autorizacion=pendiente');
    expect(
      await screen.findByText('Autorización pendiente', { selector: '[data-slot="badge"]' }),
    ).toBeTruthy();
  });

  it('the dashboard link opens the list already filtered', async () => {
    window.history.replaceState(null, '', '/admin/apoderados?autorizacion=pendiente');
    const calls = renderAdmin(SITE_ADMIN, <GuardiansScreen />, () => json(page([])));
    expect(
      await screen.findByText('Ningún apoderado tiene la autorización de datos pendiente.'),
    ).toBeTruthy();
    expect(calls[0]?.path).toBe('/guardians?page=1&pageSize=25&consent=pending');
  });
});

describe('GuardianRecordPage', () => {
  it('shows children with links and is read-only for GENERAL_ADMIN', async () => {
    renderAdmin(me({ role: 'GENERAL_ADMIN' }), <GuardianRecordPage />, base);
    const child = await screen.findByRole('link', { name: 'Mateo Quispe Huamán' });
    expect(child.getAttribute('href')).toBe(`/admin/alumnos/ficha?id=${STUDENT_ID}`);
    expect(screen.queryByRole('button', { name: /Editar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Retirar autorización/ })).toBeNull();
  });

  it('cannot be deleted while it has children (API 409 GUARDIAN_HAS_STUDENTS)', async () => {
    renderAdmin(SITE_ADMIN, <GuardianRecordPage />, base);
    const remove = await screen.findByRole('button', { name: /Eliminar/ });
    expect(remove.hasAttribute('disabled')).toBe(true);
  });

  it('deletes an orphan guardian and goes back to the list', async () => {
    const orphan = guardian({ children: [] });
    const calls = renderAdmin(me(), <GuardianRecordPage />, (call) =>
      call.method === 'DELETE' ? noContent() : json(orphan),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Eliminar/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Eliminar' }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/admin/apoderados'));
    expect(calls.find((c) => c.method === 'DELETE')?.path).toBe(`/guardians/${GUARDIAN_ID}`);
  });

  it('edits changed fields only and marks a taken email on its field', async () => {
    let answer: Response | null = null;
    const calls = renderAdmin(SITE_ADMIN, <GuardianRecordPage />, (call) =>
      call.method === 'PATCH' ? (answer ?? json(ROSA)) : base(call),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Editar/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.input(within(dialog).getByLabelText('Celular'), { target: { value: '987 654 321' } });
    answer = problem(409, 'USER_ALREADY_EXISTS');
    fireEvent.input(within(dialog).getByLabelText('Correo electrónico'), {
      target: { value: 'otro@mail.test' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() =>
      expect(within(dialog).getByLabelText('Correo electrónico').getAttribute('aria-invalid')).toBe(
        'true',
      ),
    );
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.body).toEqual({ phone: '987654321', email: 'otro@mail.test' });
    expect(GuardianUpdateSchema.safeParse(patch?.body).success).toBe(true);
  });

  it('records the data consent and withdraws the image consent with a warning', async () => {
    const pending = guardian({ dataConsentAt: null });
    const calls = renderAdmin(SITE_ADMIN, <GuardianRecordPage />, (call) =>
      call.method === 'PATCH' ? json(pending) : json(pending),
    );
    const create = await screen.findByRole('button', { name: /Crear cuenta/ });
    expect(create.hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(/Primero registra su autorización/)).toBeTruthy();

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Registrar autorización' })[0] as Element,
    );
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Ley 29733/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar' }));
    await screen.findByText('Se registró la autorización de datos.');

    fireEvent.click(screen.getByRole('button', { name: 'Retirar autorización' }));
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/se eliminarán de inmediato/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retirar autorización' }));
    await screen.findByText('Se retiró la autorización de imagen.');
    expect(calls.filter((c) => c.method === 'PATCH').map((c) => c.body)).toEqual([
      { dataConsent: true },
      { imageConsent: false },
    ]);
  });

  it('manages the guardian portal account on its own endpoint', async () => {
    const withAccount = guardian({
      hasAccount: true,
      account: {
        userId: 'u2',
        username: 'rosa@mail.test',
        status: 'ACTIVE',
        mustChangePassword: false,
        lastLoginAt: null,
      },
    });
    const calls = renderAdmin(SITE_ADMIN, <GuardianRecordPage />, (call) =>
      call.method === 'PATCH'
        ? json({ ...withAccount.account, status: 'INACTIVE' })
        : json(withAccount),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Desactivar/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Desactivar' }));
    await screen.findByText('Se desactivó la cuenta.');
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({
      path: `/guardians/${GUARDIAN_ID}/account`,
      body: { status: 'INACTIVE' },
    });
  });
});
