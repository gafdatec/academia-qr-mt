// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditLogItem } from '@/lib/audit/audit-api';
import { type ApiCall, json, page, problem } from '@/test/fake-api';
import { me, SITE_A_ID, site } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { renderAdmin } from '@/test/render-admin';
import { AuditScreen } from './audit-screen';

const ACTOR = '0190a000-0000-7000-8000-0000000000c1';
const STUDENT = '0190a000-0000-7000-8000-0000000000e1';

const UPDATE: AuditLogItem = {
  id: '0190a000-0000-7000-8000-0000000000a9',
  createdAt: '2026-11-11T15:00:00.000Z',
  action: 'UPDATE',
  entity: 'student',
  entityId: STUDENT,
  siteId: SITE_A_ID,
  actorId: ACTOR,
  actorRole: 'SITE_ADMIN',
  before: { firstName: 'Mateo', status: 'ACTIVE', documentNumber: '7****21' },
  after: { firstName: 'Mateo <b>Andrés</b>', status: 'ACTIVE', documentNumber: '7****21' },
  ip: '10.0.0.7',
  actor: { firstName: 'Luis', lastName: 'Quispe' },
};
const LOGIN: AuditLogItem = {
  ...UPDATE,
  id: '0190a000-0000-7000-8000-0000000000aa',
  action: 'LOGIN_FAILED',
  entity: 'user',
  entityId: null,
  siteId: null,
  actorId: null,
  actorRole: null,
  before: null,
  after: { reason: 'BAD_PASSWORD' },
  actor: null,
};

function api(call: ApiCall): Response {
  const path = call.path.split('?')[0];
  if (path === '/audit-logs') return json(page([UPDATE, LOGIN], 2));
  if (path === '/sites') return json(page([site()]));
  return problem(404, 'NOT_FOUND');
}

afterEach(() => {
  resetListState();
  cleanup();
  vi.unstubAllGlobals();
});

describe('AuditScreen', () => {
  it('lists the trail for the general admin without the site header', async () => {
    const calls = renderAdmin(me({ role: 'GENERAL_ADMIN' }), <AuditScreen />, api);
    expect(await screen.findByText('Luis Quispe')).toBeTruthy();
    const rows = screen.getByRole('list');
    expect(within(rows).getByText('Modificación')).toBeTruthy();
    expect(within(rows).getByText('Ingreso fallido')).toBeTruthy();
    expect(within(rows).getByText('Sistema')).toBeTruthy();
    const list = calls.find((c) => c.path.startsWith('/audit-logs'));
    expect(list?.path).toBe('/audit-logs?page=1&pageSize=25');
    expect(list?.headers['x-site-id']).toBeUndefined();
  });

  it('shows only the changed fields as text and pins the record history', async () => {
    const calls = renderAdmin(me(), <AuditScreen />, api);
    const [open] = await screen.findAllByRole('button', { name: /^Ver cambios: Modificación/ });
    fireEvent.click(open as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Nombres')).toBeTruthy();
    expect(within(dialog).getByText('Mateo <b>Andrés</b>')).toBeTruthy();
    expect(dialog.querySelector('b')).toBeNull();
    expect(within(dialog).queryByText('Estado')).toBeNull();
    expect(within(dialog).getByText('10.0.0.7')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('checkbox'));
    expect(within(dialog).getByText('Estado')).toBeTruthy();
    expect(within(dialog).getAllByText('7****21')).toHaveLength(2);

    fireEvent.click(within(dialog).getByRole('button', { name: /Historial de este registro/ }));
    expect(await screen.findByText('Historial de: Alumno')).toBeTruthy();
    await waitFor(() =>
      expect(calls.some((c) => c.path.includes(`entityId=${STUDENT}`))).toBe(true),
    );
    expect(calls.some((c) => c.path.includes('entity=student'))).toBe(true);
  });

  it('filters by action and date range (whole Lima days)', async () => {
    const calls = renderAdmin(me(), <AuditScreen />, api);
    await screen.findByText('Luis Quispe');
    fireEvent.change(screen.getByLabelText('Acción'), { target: { value: 'EXPORT' } });
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-11-11' } });
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.path.includes('action=EXPORT') &&
            c.path.includes('from=2026-11-01T00%3A00%3A00-05%3A00') &&
            c.path.includes('to=2026-11-12T00%3A00%3A00-05%3A00'),
        ),
      ).toBe(true),
    );
  });

  it('gives the site admin no access and makes no audit request', async () => {
    const calls = renderAdmin(me({ role: 'SITE_ADMIN' }), <AuditScreen />, api);
    expect(screen.getByText('Sin acceso')).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.path.startsWith('/audit-logs'))).toBe(false));
  });
});
