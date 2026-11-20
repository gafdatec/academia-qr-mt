// @vitest-environment happy-dom
import { GroupCreateSchema } from '@alq/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { group } from '@/test/catalog-fixtures';
import { type ApiCall, json, page, problem } from '@/test/fake-api';
import { me, SITE_A_ID } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { renderAdmin } from '@/test/render-admin';
import { GroupsScreen } from './groups-screen';

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });

function base(call: ApiCall): Response {
  if (call.path.startsWith('/groups?')) return json(page([group()]));
  if (call.method === 'POST' && call.path === '/groups')
    return json(group({ name: 'Sub-10' }), 201);
  return problem(404, 'NOT_FOUND');
}

const byId = (id: string) => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`no #${id}`);
  return element;
};
const setValue = (id: string, value: string) => fireEvent.input(byId(id), { target: { value } });
const choose = (id: string, value: string) => fireEvent.change(byId(id), { target: { value } });

afterEach(() => {
  resetListState();
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe('GroupsScreen', () => {
  it('lists the active groups of the site with x-site-id and their schedule', async () => {
    const calls = renderAdmin(SITE_ADMIN, <GroupsScreen />, base);
    const link = await screen.findByRole('link', { name: /Sub-12 tarde/ });
    expect(link.getAttribute('href')).toBe(`/admin/grupos/ficha?id=${group().id}`);
    expect(screen.getByText('Lun y Mié 16:00–17:30')).toBeTruthy();
    expect(screen.getByText('1 / 20 alumnos')).toBeTruthy();
    const list = calls.find((c) => c.path.startsWith('/groups?'));
    expect(list?.path).toBe('/groups?page=1&pageSize=25&status=ACTIVE');
    expect(list?.headers['x-site-id']).toBe(SITE_A_ID);

    choose('groups-weekday', 'SATURDAY');
    await waitFor(() =>
      expect(calls.at(-1)?.path).toBe('/groups?page=1&pageSize=25&status=ACTIVE&weekday=SATURDAY'),
    );
  });

  it('is read-only for GENERAL_ADMIN', async () => {
    renderAdmin(me({ role: 'GENERAL_ADMIN' }), <GroupsScreen />, base);
    expect(await screen.findByText('Sub-12 tarde')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Nuevo grupo/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Planes de cuota/ })).toBeTruthy();
  });

  it('creates a group with two classes (Mon → Wed) and the site in the body', async () => {
    const calls = renderAdmin(SITE_ADMIN, <GroupsScreen />, base);
    fireEvent.click(await screen.findByRole('button', { name: /Nuevo grupo/ }));
    const dialog = await screen.findByRole('dialog');
    setValue('new-group-name', 'Sub-10');
    setValue('new-group-min-year', '2016');
    fireEvent.click(within(dialog).getByRole('button', { name: /Agregar clase/ }));
    // "Agregar clase" is not a submit button: nothing is sent until "Crear grupo".
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Crear grupo' }));
    expect(await screen.findByText(/Se creó el grupo Sub-10/)).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.headers['x-site-id']).toBeUndefined();
    expect(post?.body).toEqual({
      siteId: SITE_A_ID,
      name: 'Sub-10',
      minBirthYear: 2016,
      schedules: [
        { weekday: 'MONDAY', startTime: '16:00', endTime: '17:30', location: null },
        { weekday: 'WEDNESDAY', startTime: '16:00', endTime: '17:30', location: null },
      ],
    });
    expect(GroupCreateSchema.safeParse(post?.body).success).toBe(true);
  });

  it('shows the overlap before sending and maps GROUP_NAME_TAKEN to the name', async () => {
    const calls = renderAdmin(SITE_ADMIN, <GroupsScreen />, (call) =>
      call.method === 'POST' ? problem(409, 'GROUP_NAME_TAKEN') : base(call),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Nuevo grupo/ }));
    const dialog = await screen.findByRole('dialog');
    setValue('new-group-name', 'Sub-12 tarde');
    fireEvent.click(within(dialog).getByRole('button', { name: /Agregar clase/ }));
    // The appended row renders on the next commit.
    expect(await within(dialog).findByText('Clase 2')).toBeTruthy();
    choose('new-group-slot-1-weekday', 'MONDAY');
    setValue('new-group-slot-1-start', '17:00');
    setValue('new-group-slot-1-end', '18:00');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Crear grupo' }));
    expect(await within(dialog).findByText(/Se cruza con el lunes 16:00–17:30/)).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    fireEvent.click(within(dialog).getAllByRole('button', { name: /Quitar/ })[1] as HTMLElement);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Crear grupo' }));
    await waitFor(() => expect(byId('new-group-name').getAttribute('aria-invalid')).toBe('true'));
    expect(within(dialog).getAllByText(/Ya existe un grupo con ese nombre/).length).toBeGreaterThan(
      0,
    );
  });
});
