// @vitest-environment happy-dom
import { type DashboardSummary, SITE_HEADER } from '@alq/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '@/lib/auth/session-context';
import { ActiveSiteProvider } from '@/lib/site/site-context';
import { DASHBOARD, EMPTY_DASHBOARD } from '@/test/dashboard-fixtures';
import { type ApiCall, fakeApi, json, page, problem } from '@/test/fake-api';
import { me, SITE_A_ID } from '@/test/fixtures';
import { Dashboard } from './dashboard';

const ME = me({ role: 'SITE_ADMIN' });

function renderDashboard(answer: (period: string) => DashboardSummary | Response) {
  const calls = fakeApi((call: ApiCall) => {
    const [path, query = ''] = call.path.split('?');
    if (path === '/dashboard') {
      const result = answer(new URLSearchParams(query).get('period') ?? '');
      return result instanceof Response ? result : json(result);
    }
    // Notices and "Primeros pasos" of the home: nothing to show.
    if (path === '/groups') return json(page([]));
    if (path === '/guardians') return json(page([]));
    return problem(404, 'NOT_FOUND');
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SessionProvider me={ME}>
        <ActiveSiteProvider me={ME}>
          <Dashboard />
        </ActiveSiteProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return calls;
}

const dashboardCalls = (calls: ApiCall[]) => calls.filter((c) => c.path.startsWith('/dashboard'));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Dashboard (F34, GET /dashboard?date&period)', () => {
  it('asks for 30 days with the active site and shows the five KPIs with their trend', async () => {
    const calls = renderDashboard(() => DASHBOARD);
    await screen.findByText('Alumnos activos');
    const call = dashboardCalls(calls)[0];
    expect(call?.path).toMatch(/^\/dashboard\?date=\d{4}-\d{2}-\d{2}&period=30d$/);
    expect(call?.headers[SITE_HEADER]).toBe(SITE_A_ID);

    const card = (label: string) => screen.getByText(label).closest('li') as HTMLElement;
    expect(within(card('Alumnos activos')).getByText('52')).toBeTruthy();
    expect(within(card('Alumnos activos')).getByText('subió 2 (4 %)')).toBeTruthy();
    expect(within(card('Asistencia')).getByText('90 %')).toBeTruthy();
    expect(within(card('Asistencia')).getByText('+1.5 pts')).toBeTruthy();
    expect(within(card('Ingresos')).getByText('+8.4 %')).toBeTruthy();
    expect(within(card('Nuevos alumnos')).getByText('bajó 2 (40 %)')).toBeTruthy();
    expect(within(card('Deuda vencida')).getByText(/4 alumnos · al día de hoy/)).toBeTruthy();
    expect(screen.getAllByText('vs. los 30 días anteriores')).toHaveLength(4);
    expect(screen.getByText('Del 11/10/2026 al 09/11/2026')).toBeTruthy();
    // Today's count moved to the attendance chart.
    expect(screen.getByText(/hoy 36 de 40 \(6 con tardanza\)/)).toBeTruthy();
  });

  it('changing the period asks the API again and keeps the numbers on screen meanwhile', async () => {
    const calls = renderDashboard((period) =>
      period === '12m'
        ? { ...DASHBOARD, period: { ...DASHBOARD.period, key: '12m', from: '2025-11-10' } }
        : DASHBOARD,
    );
    await screen.findByText('Alumnos activos');
    fireEvent.click(screen.getByLabelText('12 meses'));
    expect(screen.getByText('Alumnos activos')).toBeTruthy(); // no spinner in between
    await screen.findByText('Del 10/11/2025 al 09/11/2026');
    expect(dashboardCalls(calls).at(-1)?.path).toMatch(/&period=12m$/);
    expect(screen.getAllByText('vs. los 12 meses anteriores').length).toBeGreaterThan(0);
  });

  it('"Ver tabla" shows the same numbers as a table and "Ver gráfico" goes back', async () => {
    renderDashboard(() => DASHBOARD);
    const toggle = await screen.findByRole('button', {
      name: 'Ver tabla: Ingresos de los últimos 12 meses',
    });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    const table = screen.getByRole('table', { name: 'Ingresos por mes' });
    expect(within(table).getAllByRole('row')).toHaveLength(13); // header + 12 months
    expect(within(table).getByText('S/ 3,110.00')).toBeTruthy();
    const back = screen.getByRole('button', {
      name: 'Ver gráfico: Ingresos de los últimos 12 meses',
    });
    expect(back.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(back);
    expect(screen.queryByRole('table', { name: 'Ingresos por mes' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Ver tabla: Horas con más asistencia' }));
    const heat = screen.getByRole('table', { name: 'Asistencias por día y hora' });
    expect(within(heat).getByRole('columnheader', { name: '17:00' })).toBeTruthy();
    expect(within(heat).getByRole('row', { name: /Lunes 12 20 0/ })).toBeTruthy();
  });

  it('lists payment states with labels, groups by occupancy and charges due soon', async () => {
    renderDashboard(() => DASHBOARD);
    const status = (await screen.findByRole('heading', { name: 'Estado de pagos' })).closest(
      'section',
    ) as HTMLElement;
    expect(within(status).getByText('52 alumnos activos hoy')).toBeTruthy();
    expect(within(status).getByText('Al día')).toBeTruthy();
    expect(within(status).getByText('77 %')).toBeTruthy();
    expect(screen.getByText('Sobrecupo')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sub-13' }).getAttribute('href')).toContain(
      '/admin/grupos/ficha?id=',
    );
    expect(screen.getByRole('link', { name: 'Lucía Ramos' }).getAttribute('href')).toBe(
      '/admin/alumnos/ficha?id=0190a000-0000-7000-8000-000000000102',
    );
    expect(screen.getByText('Y 11 cuotas más en los próximos 7 días.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Mateo Quispe' })).toBeTruthy();
  });

  it('a new academy sees empty states instead of empty charts', async () => {
    renderDashboard(() => EMPTY_DASHBOARD);
    expect(await screen.findByText('Todavía no hay cuotas ni pagos')).toBeTruthy();
    expect(screen.getByText('Sin clases en los últimos 30 días')).toBeTruthy();
    expect(screen.getByText('Todavía no hay asistencias')).toBeTruthy();
    expect(screen.getByText('Todavía no hay grupos')).toBeTruthy();
    expect(screen.getByText('Sin altas ni bajas en 12 meses')).toBeTruthy();
    expect(screen.getByText('Sin alumnos activos')).toBeTruthy();
    expect(screen.getByText('No hay cuotas por vencer esta semana.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Ver tabla/ })).toBeNull();
    expect(screen.getAllByText('Sin cambios').length).toBe(3);
    expect(screen.getByText('Sin clases en el periodo')).toBeTruthy();
    expect(screen.getByText('Nadie tiene cuotas vencidas')).toBeTruthy();
  });

  it('shows API errors with a retry', async () => {
    let fail = true;
    const calls = renderDashboard(() => (fail ? problem(500, 'INTERNAL') : DASHBOARD));
    const alert = await screen.findByRole('alert');
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }));
    await screen.findByText('Alumnos activos');
    expect(dashboardCalls(calls).length).toBeGreaterThanOrEqual(2);
  });
});
