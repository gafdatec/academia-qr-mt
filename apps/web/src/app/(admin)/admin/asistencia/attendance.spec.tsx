// @vitest-environment happy-dom
import { limaToday } from '@alq/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ATTENDANCE_ID, attendance, session } from '@/test/attendance-fixtures';
import { GROUP_ID, group } from '@/test/catalog-fixtures';
import { type ApiCall, json, page, problem } from '@/test/fake-api';
import { me, SITE_A_ID } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { renderAdmin } from '@/test/render-admin';
import { AttendanceScreen } from './attendance-screen';
import { RollCallPage } from './clase/roll-call';

const nav = vi.hoisted(() => ({ search: '', push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push }),
}));

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });
const LUCIA = '0190a000-0000-7000-8000-0000000000e2';

function base(call: ApiCall): Response {
  if (call.path.startsWith('/attendance?')) {
    return json(page([attendance({ hadOverdueDebt: true, capturedOffline: true })]));
  }
  if (call.path.startsWith('/groups?')) return json(page([group()]));
  if (call.path.startsWith('/attendance/session?')) return json(session({ date: limaToday() }));
  if (call.method === 'PATCH') return json(attendance({ status: 'LATE' }));
  if (call.method === 'POST' && call.path === '/attendance') {
    return json(attendance({ id: LUCIA, method: 'MANUAL', status: 'EXCUSED' }), 201);
  }
  return problem(404, 'NOT_FOUND');
}

beforeEach(() => {
  nav.search = '';
  nav.push.mockReset();
});
afterEach(() => {
  resetListState();
  cleanup();
  vi.unstubAllGlobals();
});

describe('AttendanceScreen', () => {
  it('lists the day of the active site and corrects with a reason (status only if changed)', async () => {
    const calls = renderAdmin(SITE_ADMIN, <AttendanceScreen />, base);
    expect(await screen.findByText('Mateo Quispe Huamán')).toBeTruthy();
    const list = calls.find((c) => c.path.startsWith('/attendance?'));
    expect(list?.path).toBe(`/attendance?page=1&pageSize=25&date=${limaToday()}`);
    expect(list?.headers['x-site-id']).toBe(SITE_A_ID);
    expect(screen.getByText('Cuota vencida')).toBeTruthy();
    expect(screen.getByText('Sin conexión')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Abrir escáner/ })).toBeTruthy();

    fireEvent.click(
      screen.getByRole('button', { name: 'Corregir la asistencia de Mateo Quispe Huamán' }),
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await within(dialog).findByText('Ingresa el motivo.')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('Estado'), { target: { value: 'LATE' } });
    fireEvent.input(within(dialog).getByLabelText('Motivo de la corrección'), {
      target: { value: 'Llegó 20 minutos tarde' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText(/Se corrigió la asistencia/)).toBeTruthy();
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.path).toBe(`/attendance/${ATTENDANCE_ID}`);
    expect(patch?.body).toEqual({ status: 'LATE', notes: 'Llegó 20 minutos tarde' });
    expect(patch?.headers['x-site-id']).toBeUndefined();
  });

  it('filters by group and status; opens the roll call of a group', async () => {
    const calls = renderAdmin(SITE_ADMIN, <AttendanceScreen />, base);
    await screen.findByText('Mateo Quispe Huamán');
    fireEvent.change(screen.getByLabelText('Grupo', { selector: '#attendance-group' }), {
      target: { value: GROUP_ID },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tardanza' }));
    await waitFor(() =>
      expect(calls.some((c) => c.path.includes(`groupId=${GROUP_ID}&status=LATE`))).toBe(true),
    );
    fireEvent.change(screen.getByLabelText('Grupo', { selector: '#roll-call-group' }), {
      target: { value: GROUP_ID },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Abrir lista' }));
    expect(nav.push).toHaveBeenCalledWith(`/admin/asistencia/clase?grupo=${GROUP_ID}`);
  });

  it('GENERAL_ADMIN only reads', async () => {
    renderAdmin(me({ role: 'GENERAL_ADMIN' }), <AttendanceScreen />, base);
    expect(await screen.findByText('Mateo Quispe Huamán')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Corregir/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Abrir escáner/ })).toBeNull();
  });
});

describe('RollCallPage', () => {
  it('never calls the API with a bad group id; 404 = not found', async () => {
    nav.search = 'grupo=../../users';
    const calls = renderAdmin(SITE_ADMIN, <RollCallPage />, base);
    expect(screen.getByText(/No encontramos este grupo/)).toBeTruthy();
    expect(calls).toHaveLength(0);
    cleanup();
    nav.search = `grupo=${GROUP_ID}`;
    renderAdmin(SITE_ADMIN, <RollCallPage />, () => problem(404, 'NOT_FOUND'));
    expect(await screen.findByText(/No encontramos este grupo/)).toBeTruthy();
  });

  it('shows who came and records the missing one by hand (fixed group and day)', async () => {
    nav.search = `grupo=${GROUP_ID}`;
    const calls = renderAdmin(SITE_ADMIN, <RollCallPage />, base);
    expect(await screen.findByText('Sin registro: 1')).toBeTruthy();
    const sessionCall = calls.find((c) => c.path.startsWith('/attendance/session?'));
    expect(sessionCall?.path).toBe(`/attendance/session?groupId=${GROUP_ID}&date=${limaToday()}`);
    expect(sessionCall?.headers['x-site-id']).toBeUndefined();
    expect(screen.getByText('Presente: 1')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Registrar la asistencia de Lucía Rojas' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText('Grupo')).toBeNull();
    fireEvent.change(within(dialog).getByLabelText('Estado'), { target: { value: 'EXCUSED' } });
    fireEvent.input(within(dialog).getByLabelText('Motivo'), { target: { value: 'Cita médica' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar' }));
    expect(await screen.findByText(/Se registró justificada/)).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toMatchObject({
      studentId: LUCIA,
      groupId: GROUP_ID,
      sessionDate: limaToday(),
      status: 'EXCUSED',
      notes: 'Cita médica',
    });
    expect(post?.body).not.toHaveProperty('makeupCreditId');
  });

  it('GENERAL_ADMIN sees the roll call without write buttons', async () => {
    nav.search = `grupo=${GROUP_ID}`;
    renderAdmin(me({ role: 'GENERAL_ADMIN' }), <RollCallPage />, base);
    expect(await screen.findByText('Lucía Rojas')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Registrar la asistencia/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Corregir/ })).toBeNull();
  });
});
