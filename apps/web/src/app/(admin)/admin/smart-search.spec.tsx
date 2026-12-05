// @vitest-environment happy-dom
import { type DashboardSummary, type SearchHit, SITE_HEADER } from '@alq/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Highlight } from '@/components/highlight';
import { SessionProvider } from '@/lib/auth/session-context';
import { ActiveSiteProvider } from '@/lib/site/site-context';
import { type ApiCall, fakeApi, json, problem } from '@/test/fake-api';
import { me, SITE_A_ID } from '@/test/fixtures';
import { Dashboard } from './dashboard';
import { SearchResults } from './search-results';
import { SmartSearch } from './smart-search';

const ME = me({ role: 'SITE_ADMIN' });

const hit = (i: number, over: Partial<SearchHit> = {}): SearchHit => ({
  kind: 'student',
  id: `0190a000-0000-7000-8000-0000000001${String(i).padStart(2, '0')}`,
  fullName: `Alumno ${i} Quispe`,
  document: `7123456${i % 10}`,
  detail: 'Sub-11 · Lima Centro',
  active: true,
  overdue: false,
  ...over,
});
const MATEO = hit(1, { fullName: 'Mateo Quispe', document: '71234567', overdue: true });
const MANY = Array.from({ length: 12 }, (_, i) => hit(i + 2));

const SUMMARY: DashboardSummary = {
  date: '2026-11-09',
  attendanceToday: { present: 30, late: 6, expected: 40 },
  activeStudents: 52,
  overdue: { students: 4, amount: '480.00' },
  monthIncome: { amount: '3250.50', payments: 21 },
  week: Array.from({ length: 7 }, (_, i) => ({ date: `2026-11-0${i + 3}`, count: i * 3 })),
  overdueTop: [
    {
      studentId: MATEO.id,
      fullName: 'Mateo Quispe',
      siteName: 'Lima Centro',
      charges: 2,
      amount: '240.00',
    },
  ],
  // B35 series (the current dashboard does not read them yet: F34).
  period: {
    key: '30d',
    from: '2026-10-11',
    to: '2026-11-09',
    previousFrom: '2026-09-11',
    previousTo: '2026-10-10',
  },
  kpis: {
    students: { value: 52, previous: 50 },
    attendanceRate: { value: 90, previous: 88.5 },
    income: { value: '3250.50', previous: '3000.00' },
    newStudents: { value: 3, previous: 2 },
    overdue: { value: '480.00', students: 4, previous: null },
  },
  incomeByMonth: [],
  paymentStatus: { upToDate: 40, dueSoon: 8, overdue: 4 },
  dueSoon: { total: 0, items: [] },
  attendanceDaily: [],
  heatmap: [],
  occupancy: [],
  movements: [],
};

function api(call: ApiCall): Response {
  const [path, query = ''] = call.path.split('?');
  const params = new URLSearchParams(query);
  if (path === '/dashboard') return json(SUMMARY);
  if (path !== '/search') return problem(404, 'NOT_FOUND');
  const q = params.get('q') ?? '';
  if (q === '71234567') return json({ items: [MATEO], total: 1 });
  if (q === 'quispe') return json({ items: MANY, total: 30 });
  if (q === 'boom') return problem(429, 'RATE_LIMITED');
  return json({ items: [], total: 0 });
}

function renderWith(ui: ReactNode) {
  const calls = fakeApi(api);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SessionProvider me={ME}>
        <ActiveSiteProvider me={ME}>{ui}</ActiveSiteProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return calls;
}

const type = (value: string) =>
  fireEvent.change(screen.getByLabelText('Buscar alumno o apoderado'), { target: { value } });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SmartSearch (GET /search)', () => {
  it('waits for 2 characters before calling the API', () => {
    const calls = renderWith(<SmartSearch />);
    type('q');
    expect(screen.getByText('Escribe al menos 2 caracteres para buscar.')).toBeTruthy();
    expect(calls.filter((c) => c.path.startsWith('/search'))).toHaveLength(0);
  });

  it('finds a student by DNI with the active site header, highlights and links it', async () => {
    const calls = renderWith(<SmartSearch />);
    type('71234567');
    const mark = await screen.findByText('71234567', { selector: 'mark' });
    expect(mark).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Mateo Quispe' }).getAttribute('href')).toBe(
      `/admin/alumnos/ficha?id=${MATEO.id}`,
    );
    expect(screen.getByText('Deuda vencida')).toBeTruthy();
    const call = calls.find((c) => c.path.startsWith('/search'));
    expect(call?.path).toBe('/search?q=71234567&kind=all&status=active');
    expect(call?.headers[SITE_HEADER]).toBe(SITE_A_ID);
  });

  it('sends the kind and status filters', async () => {
    const calls = renderWith(<SmartSearch />);
    fireEvent.click(screen.getByLabelText('Apoderados'));
    fireEvent.click(screen.getByLabelText('Solo activos'));
    type('rosa');
    await screen.findByText(/No encontramos coincidencias/);
    expect(calls.at(-1)?.path).toBe('/search?q=rosa&kind=guardians&status=all');
  });

  it('previews 8 results, expands, and says how many matched in total', async () => {
    renderWith(<SmartSearch />);
    type('quispe');
    const more = await screen.findByRole('button', { name: 'Mostrar los 12 resultados' });
    expect(screen.getAllByRole('listitem')).toHaveLength(8);
    fireEvent.click(more);
    expect(screen.getAllByRole('listitem')).toHaveLength(12);
    expect(screen.getByText(/Mostrando 12 de 30/)).toBeTruthy();
  });

  it('shows API errors in Spanish', async () => {
    renderWith(<SmartSearch />);
    type('boom');
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('treats markup typed in the box as plain text (F2 audit carry-over)', async () => {
    renderWith(<SmartSearch />);
    type('<script>alert(1)</script><img src=x onerror=alert(1)>');
    expect(await screen.findByText(/No encontramos coincidencias/)).toBeTruthy();
    expect(document.querySelector('script, img[onerror]')).toBeNull();
  });
});

describe('Dashboard (GET /dashboard)', () => {
  it('shows the API numbers without the demo notice', async () => {
    const calls = renderWith(<Dashboard />);
    expect(await screen.findByText('36')).toBeTruthy();
    expect(screen.getByText(/90% de 40 esperados · 6 con tardanza/)).toBeTruthy();
    expect(screen.queryByText(/Datos de ejemplo/)).toBeNull();
    await waitFor(() =>
      expect(calls.some((c) => c.path.startsWith('/dashboard?date='))).toBe(true),
    );
    expect(calls.find((c) => c.path.startsWith('/dashboard'))?.headers[SITE_HEADER]).toBe(
      SITE_A_ID,
    );
  });
});

describe('Highlight', () => {
  it('renders HTML-looking names and queries as text inside <mark>', () => {
    const { container } = render(
      <Highlight text="<script>alert(1)</script> Ana" query="<script>" />,
    );
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toBe('<script>alert(1)</script> Ana');
    expect(container.querySelector('mark')?.textContent).toBe('script'); // words match, symbols are text
  });
});

describe('SearchResults', () => {
  it('opens the student or guardian record', () => {
    const guardian = hit(9, {
      kind: 'guardian',
      id: '0190a000-0000-7000-8000-0000000000f1',
      fullName: 'Rosa Huamán',
      detail: 'Apoderado de Mateo',
    });
    render(<SearchResults items={[MATEO, guardian]} query="zz" />);
    expect(screen.getByRole('link', { name: 'Mateo Quispe' }).getAttribute('href')).toBe(
      `/admin/alumnos/ficha?id=${MATEO.id}`,
    );
    expect(screen.getByRole('link', { name: 'Rosa Huamán' }).getAttribute('href')).toBe(
      '/admin/apoderados/ficha?id=0190a000-0000-7000-8000-0000000000f1',
    );
  });
});
