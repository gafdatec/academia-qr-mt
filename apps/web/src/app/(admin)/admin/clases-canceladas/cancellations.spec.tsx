// @vitest-environment happy-dom
import { ClassCancellationCreateSchema } from '@alq/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupRecordPage } from '@/app/(admin)/admin/grupos/ficha/group-record';
import { CANCELLATION_ID, cancellation } from '@/test/billing-fixtures';
import { enrollment, GROUP_ID, group, SLOT_MON } from '@/test/catalog-fixtures';
import { type ApiCall, json, page, problem } from '@/test/fake-api';
import { me, SITE_A_ID } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { MONDAY_1605 } from '@/test/offline-fixtures';
import { renderAdmin, typeInto } from '@/test/render-admin';
import { CancellationsScreen } from './cancellations-screen';

const nav = vi.hoisted(() => ({ search: '', push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push }),
}));

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });

function base(call: ApiCall): Response {
  if (call.path.startsWith('/class-cancellations?')) return json(page([cancellation()]));
  if (call.path.startsWith('/groups?')) return json(page([group()]));
  if (call.method === 'GET' && call.path === `/groups/${GROUP_ID}`) return json(group());
  if (call.path.startsWith('/enrollments?')) return json(page([enrollment()]));
  if (call.path === '/class-cancellations' && call.method === 'POST') {
    const body = call.body as { groupScheduleId: string | null };
    return json(
      cancellation({
        groupScheduleId: body.groupScheduleId,
        slot: body.groupScheduleId ? { startTime: '16:00', endTime: '17:30' } : null,
        creditsGranted: 1,
      }),
      201,
    );
  }
  if (call.path === `/class-cancellations/${CANCELLATION_ID}/revoke`) {
    return json(
      cancellation({ revokedAt: '2026-11-09T22:00:00.000Z', revokeReason: 'Sí hubo clase' }),
    );
  }
  return problem(404, 'NOT_FOUND');
}

const post = (calls: ApiCall[], path: string) =>
  calls.find((c) => c.method === 'POST' && c.path === path);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(MONDAY_1605);
  nav.search = `id=${GROUP_ID}`;
});
afterEach(() => {
  resetListState();
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe('class cancellations (F8)', () => {
  it('lists the site cancellations with their credits and reverts one with a reason', async () => {
    const calls = renderAdmin(SITE_ADMIN, <CancellationsScreen />, base);
    expect(await screen.findByText('Lluvia intensa')).toBeTruthy();
    expect(screen.getByText(/12 recuperaciones · 2 usadas/)).toBeTruthy();
    const list = calls.find((c) => c.path.startsWith('/class-cancellations?'));
    expect(list?.path).toBe('/class-cancellations?page=1&pageSize=25');
    expect(list?.headers['x-site-id']).toBe(SITE_A_ID);
    fireEvent.click(screen.getByRole('button', { name: /Revertir/ }));
    const dialog = await screen.findByRole('dialog');
    typeInto('Motivo', 'Sí hubo clase', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Revertir' }));
    expect(await screen.findByText(/Se revirtió la cancelación/)).toBeTruthy();
    expect(post(calls, `/class-cancellations/${CANCELLATION_ID}/revoke`)?.body).toEqual({
      reason: 'Sí hubo clase',
    });
  });

  it('cancels one slot of a group from the list (payload valid for the API)', async () => {
    const calls = renderAdmin(SITE_ADMIN, <CancellationsScreen />, base);
    await screen.findByText('Lluvia intensa');
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: /Cancelar clase/ }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole('button', { name: /Cancelar clase/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Grupo'), { target: { value: GROUP_ID } });
    fireEvent.change(within(dialog).getByLabelText('Horario'), { target: { value: SLOT_MON } });
    typeInto('Motivo', 'Cancha cerrada', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar la clase' }));
    expect(await screen.findByText(/1 clase de recuperación entregada/)).toBeTruthy();
    const body = post(calls, '/class-cancellations')?.body;
    expect(body).toEqual({
      groupId: GROUP_ID,
      sessionDate: '2026-11-09',
      groupScheduleId: SLOT_MON,
      reason: 'Cancha cerrada',
    });
    expect(ClassCancellationCreateSchema.safeParse(body).success).toBe(true);
  });

  it('the group record cancels the whole day; NO_CLASS_ON_DATE marks the date', async () => {
    const calls = renderAdmin(SITE_ADMIN, <GroupRecordPage />, (call) =>
      call.method === 'POST' &&
      call.path === '/class-cancellations' &&
      (call.body as { sessionDate: string }).sessionDate === '2026-11-10'
        ? problem(409, 'NO_CLASS_ON_DATE')
        : base(call),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Cancelar clase/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText('Grupo')).toBeNull();
    fireEvent.input(within(dialog).getByLabelText('Fecha de la clase'), {
      target: { value: '2026-11-10' },
    });
    expect(await within(dialog).findByText('El grupo no tiene clase ese día.')).toBeTruthy();
    typeInto('Motivo', 'Lluvia intensa', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar la clase' }));
    await waitFor(() =>
      expect(within(dialog).getByLabelText('Fecha de la clase').getAttribute('aria-invalid')).toBe(
        'true',
      ),
    );
    fireEvent.input(within(dialog).getByLabelText('Fecha de la clase'), {
      target: { value: '2026-11-09' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar la clase' }));
    expect(await screen.findByText(/1 alumno recibió una clase de recuperación/)).toBeTruthy();
    const sent = calls.filter((c) => c.method === 'POST' && c.path === '/class-cancellations');
    expect(sent.at(-1)?.body).toMatchObject({ groupId: GROUP_ID, groupScheduleId: null });
  });

  it('GENERAL_ADMIN only reads: no cancel or revert buttons', async () => {
    renderAdmin(me({ role: 'GENERAL_ADMIN' }), <CancellationsScreen />, base);
    expect(await screen.findByText('Lluvia intensa')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Cancelar clase|Revertir/ })).toBeNull();
    cleanup();
    renderAdmin(me({ role: 'GENERAL_ADMIN' }), <GroupRecordPage />, base);
    expect(await screen.findByText('Carlos Rojas')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Cancelar clase/ })).toBeNull();
  });
});
