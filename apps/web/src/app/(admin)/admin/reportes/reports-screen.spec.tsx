// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { group } from '@/test/catalog-fixtures';
import { type ApiCall, json, page, problem } from '@/test/fake-api';
import { me, SITE_A_ID } from '@/test/fixtures';
import { renderAdmin } from '@/test/render-admin';
import { ReportsScreen } from './reports-screen';

const file = (name: string) =>
  new Response(new Blob(['a;b\r\n'], { type: 'text/csv' }), {
    status: 200,
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${name}"`,
    },
  });

function api(call: ApiCall): Response {
  const path = call.path.split('?')[0];
  if (path === '/groups') return json(page([group()]));
  if (path === '/reports/students') return file('padron-alumnos-2026-11-11.csv');
  if (path === '/reports/overdue') return problem(422, 'REPORT_TOO_LARGE');
  return problem(404, 'NOT_FOUND');
}

let clicked: string[];
beforeEach(() => {
  clicked = [];
  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: vi.fn(() => 'blob:fake'),
      revokeObjectURL: vi.fn(),
    }),
  );
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicked.push(this.download);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const card = (title: string) => screen.getByRole('region', { name: title });

describe('ReportsScreen', () => {
  it('shows the four reports with Excel and CSV downloads', async () => {
    renderAdmin(me({ role: 'SITE_ADMIN' }), <ReportsScreen />, api);
    for (const title of ['Padrón de alumnos', 'Asistencia', 'Pagos recibidos', 'Morosidad']) {
      const region = card(title);
      expect(within(region).getByRole('button', { name: /Descargar Excel/ })).toBeTruthy();
      expect(within(region).getByRole('button', { name: /CSV/ })).toBeTruthy();
    }
    expect(screen.getByText(/DNI de menores/)).toBeTruthy();
  });

  it('downloads the roster of the active site with the chosen filters and saves the file', async () => {
    const calls = renderAdmin(me({ role: 'SITE_ADMIN' }), <ReportsScreen />, api);
    const region = card('Padrón de alumnos');
    await within(region).findByRole('option', { name: 'Sub-12 tarde' });
    fireEvent.click(within(region).getByRole('button', { name: 'Todos' }));
    fireEvent.change(within(region).getByLabelText('Grupo'), { target: { value: group().id } });
    fireEvent.click(within(region).getByRole('button', { name: /CSV/ }));
    expect(await within(region).findByText('padron-alumnos-2026-11-11.csv')).toBeTruthy();
    const call = calls.find((c) => c.path.startsWith('/reports/students'));
    expect(call?.path).toBe(`/reports/students?format=csv&status=all&groupId=${group().id}`);
    expect(call?.headers['x-site-id']).toBe(SITE_A_ID);
    expect(clicked).toEqual(['padron-alumnos-2026-11-11.csv']);
  });

  it('blocks an invalid range before any request', async () => {
    const calls = renderAdmin(me({ role: 'SITE_ADMIN' }), <ReportsScreen />, api);
    const region = card('Asistencia');
    fireEvent.change(within(region).getByLabelText('Desde'), { target: { value: '2026-01-01' } });
    fireEvent.change(within(region).getByLabelText('Hasta'), { target: { value: '2026-06-01' } });
    const excel = within(region).getByRole('button', {
      name: /Descargar Excel/,
    }) as HTMLButtonElement;
    expect(excel.disabled).toBe(true);
    expect(within(region).getByText('El rango puede cubrir como máximo 92 días.')).toBeTruthy();
    fireEvent.click(excel);
    expect(calls.some((c) => c.path.startsWith('/reports/attendance'))).toBe(false);
  });

  it('explains a report that is too large (422) in Spanish', async () => {
    renderAdmin(me({ role: 'GENERAL_ADMIN' }), <ReportsScreen />, api);
    const region = card('Morosidad');
    fireEvent.click(within(region).getByRole('button', { name: /Descargar Excel/ }));
    expect(await within(region).findByText(/más de 20 000 filas/)).toBeTruthy();
    expect(clicked).toEqual([]);
  });

  it('gives families no access and makes no request', async () => {
    const calls = renderAdmin(me({ role: 'GUARDIAN', sites: [] }), <ReportsScreen />, api);
    expect(screen.getByText('Sin acceso')).toBeTruthy();
    await waitFor(() => expect(calls).toEqual([]));
  });
});
