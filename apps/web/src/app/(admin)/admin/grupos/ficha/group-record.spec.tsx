// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ENROLLMENT_ID,
  enrollment,
  GROUP_ID,
  group,
  SLOT_WED,
  slot,
} from '@/test/catalog-fixtures';
import { type ApiCall, json, noContent, page, problem } from '@/test/fake-api';
import { me, STUDENT_ID } from '@/test/fixtures';
import { openMenuItem, renderAdmin } from '@/test/render-admin';
import { GroupRecordPage } from './group-record';

const nav = vi.hoisted(() => ({ search: '', push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push }),
}));

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });

function base(call: ApiCall): Response {
  if (call.method === 'GET' && call.path === `/groups/${GROUP_ID}`) return json(group());
  if (call.path.startsWith('/enrollments?')) return json(page([enrollment()]));
  return problem(404, 'NOT_FOUND');
}

const byId = (id: string) => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`no #${id}`);
  return element;
};
const setValue = (id: string, value: string) => fireEvent.input(byId(id), { target: { value } });

beforeEach(() => {
  nav.search = `id=${GROUP_ID}`;
  nav.push.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('GroupRecordPage', () => {
  it('never calls the API with an invalid id; 404 = not found', async () => {
    nav.search = 'id=../../users';
    const calls = renderAdmin(SITE_ADMIN, <GroupRecordPage />, base);
    expect(screen.getByText(/No encontramos este grupo/)).toBeTruthy();
    expect(calls).toHaveLength(0);
    cleanup();

    nav.search = `id=${GROUP_ID}`;
    renderAdmin(SITE_ADMIN, <GroupRecordPage />, () => problem(404, 'NOT_FOUND'));
    expect(await screen.findByText(/No encontramos este grupo/)).toBeTruthy();
  });

  it('shows schedule and roster without x-site-id; the student links to his record', async () => {
    const calls = renderAdmin(SITE_ADMIN, <GroupRecordPage />, base);
    expect(await screen.findByRole('heading', { name: 'Sub-12 tarde' })).toBeTruthy();
    expect(screen.getByText('Lunes · 16:00–17:30')).toBeTruthy();
    const link = await screen.findByRole('link', { name: 'Mateo Quispe Huamán' });
    expect(link.getAttribute('href')).toBe(`/admin/alumnos/ficha?id=${STUDENT_ID}`);
    const roster = calls.find((c) => c.path.startsWith('/enrollments?'));
    expect(roster?.path).toBe(`/enrollments?page=1&pageSize=100&status=OPEN&groupId=${GROUP_ID}`);
    expect(roster?.headers['x-site-id']).toBeUndefined();
    expect(calls.every((c) => c.headers['x-site-id'] === undefined)).toBe(true);
    // Open enrollments block the delete (409 GROUP_HAS_ACTIVE_ENROLLMENTS).
    expect((screen.getByRole('button', { name: /Eliminar/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('GENERAL_ADMIN reads only', async () => {
    renderAdmin(me({ role: 'GENERAL_ADMIN' }), <GroupRecordPage />, base);
    expect(await screen.findByText('Mateo Quispe Huamán')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Editar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Agregar clase/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Acciones para/ })).toBeNull();
  });

  it('checks the other slots before adding one, then sends only the changed fields', async () => {
    const calls = renderAdmin(SITE_ADMIN, <GroupRecordPage />, (call) => {
      if (call.method === 'POST' || call.method === 'PATCH') return json(group());
      return base(call);
    });
    fireEvent.click(await screen.findByRole('button', { name: /Agregar clase/ }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await within(dialog).findByText(/Se cruza con el lunes 16:00–17:30/)).toBeTruthy();
    fireEvent.change(byId('slot-weekday'), { target: { value: 'FRIDAY' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Se agregó la clase al horario.')).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      weekday: 'FRIDAY',
      startTime: '16:00',
      endTime: '17:30',
      location: null,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Editar la clase del miércoles 16:00' }));
    dialog = await screen.findByRole('dialog');
    setValue('slot-location', 'Cancha 2');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Se actualizó la clase.')).toBeTruthy();
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.path).toBe(`/groups/${GROUP_ID}/schedules/${SLOT_WED}`);
    expect(patch?.body).toEqual({ location: 'Cancha 2' });
  });

  it('removes a slot after confirming', async () => {
    const calls = renderAdmin(SITE_ADMIN, <GroupRecordPage />, (call) =>
      call.method === 'DELETE' ? noContent() : base(call),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar la clase del lunes 16:00' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/asistencias ya registradas se conservan/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Quitar' }));
    expect(await screen.findByText('Se quitó la clase del horario.')).toBeTruthy();
    expect(calls.find((c) => c.method === 'DELETE')?.path).toBe(
      `/groups/${GROUP_ID}/schedules/${slot().id}`,
    );
  });

  it('pauses an enrollment from the roster', async () => {
    const calls = renderAdmin(SITE_ADMIN, <GroupRecordPage />, (call) =>
      call.method === 'PATCH' ? json(enrollment({ status: 'PAUSED' })) : base(call),
    );
    await openMenuItem('Acciones para la matrícula de Mateo Quispe Huamán', 'Pausar');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/conserva su cupo/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pausar' }));
    expect(await screen.findByText(/Se pausó la matrícula de Mateo en Sub-12 tarde/)).toBeTruthy();
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.path).toBe(`/enrollments/${ENROLLMENT_ID}`);
    expect(patch?.body).toEqual({ status: 'PAUSED' });
    await waitFor(() =>
      expect(calls.filter((c) => c.path === `/groups/${GROUP_ID}`).length).toBeGreaterThan(1),
    );
  });
});
