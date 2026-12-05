// @vitest-environment happy-dom
import type { CalendarDayDto, StudentCalendarDto } from '@alq/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ApiCall, json, problem } from '@/test/fake-api';
import { me, STUDENT_ID } from '@/test/fixtures';
import { renderAdmin } from '@/test/render-admin';
import { StudentCalendar } from './student-calendar';

const GROUP = { groupId: '0190a000-0000-7000-8000-0000000000g1', groupName: 'Sub-10 Mañana' };

function month(m: string, marks: Record<string, CalendarDayDto['entries']>) {
  const [year, mon] = m.split('-').map(Number) as [number, number];
  const count = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const days = Array.from({ length: count }, (_, i) => {
    const date = `${m}-${String(i + 1).padStart(2, '0')}`;
    return { date, entries: marks[date] ?? [] };
  });
  return days;
}

const NOVEMBER: StudentCalendarDto = {
  studentId: STUDENT_ID,
  month: '2026-11',
  today: '2026-11-11',
  days: month('2026-11', {
    '2026-11-02': [{ ...GROUP, startTime: '16:00', kind: 'PRESENT' }],
    '2026-11-04': [{ ...GROUP, startTime: '16:00', kind: 'LATE' }],
    '2026-11-06': [{ ...GROUP, startTime: '16:00', kind: 'ABSENT' }],
    '2026-11-09': [{ ...GROUP, startTime: '16:00', kind: 'CANCELLED', reason: 'Lluvia intensa' }],
    '2026-11-10': [{ ...GROUP, groupName: 'Sub-10 Tarde', startTime: '18:00', kind: 'MAKEUP' }],
    '2026-11-11': [{ ...GROUP, startTime: '16:00', kind: 'SCHEDULED' }],
  }),
  summary: {
    expected: 3,
    present: 1,
    late: 1,
    absent: 1,
    excused: 0,
    makeup: 1,
    leave: 0,
    cancelled: 1,
    rate: 66.7,
  },
  makeups: [
    {
      id: '0190a000-0000-7000-8000-0000000000m1',
      cancelledOn: '2026-11-09',
      groupName: 'Sub-10 Mañana',
      reason: 'Lluvia intensa',
      expiresOn: '2026-12-09',
      status: 'USED',
      usedOn: '2026-11-10',
    },
  ],
};

const OCTOBER: StudentCalendarDto = {
  ...NOVEMBER,
  month: '2026-10',
  days: month('2026-10', {}),
  summary: {
    ...NOVEMBER.summary,
    expected: 0,
    present: 0,
    late: 0,
    absent: 0,
    makeup: 0,
    cancelled: 0,
    rate: null,
  },
  makeups: [],
};

function api(call: ApiCall): Response {
  if (call.path === `/students/${STUDENT_ID}/calendar?month=2026-11`) return json(NOVEMBER);
  if (call.path === `/students/${STUDENT_ID}/calendar?month=2026-10`) return json(OCTOBER);
  return problem(404, 'NOT_FOUND');
}

const day = (name: RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
  vi.setSystemTime(new Date('2026-11-11T15:00:00.000Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('F35 · StudentCalendar', () => {
  it('shows the current Lima month with each class, the summary and the makeup classes', async () => {
    const calls = renderAdmin(
      me({ role: 'SITE_ADMIN' }),
      <StudentCalendar studentId={STUDENT_ID} />,
      api,
    );
    expect(await screen.findByText('66.7 %')).toBeTruthy();
    expect(calls[0]?.path).toBe(`/students/${STUDENT_ID}/calendar?month=2026-11`);
    expect(calls[0]?.headers['x-site-id']).toBeUndefined();
    expect(screen.getByText('Noviembre 2026')).toBeTruthy();
    expect(screen.getByText(/de asistencia · 2 de 3 clases/)).toBeTruthy();

    // every day says its classes in words (never by color alone)
    expect(day(/, 2 de noviembre: Sub-10 Mañana 16:00: Presente/)).toBeTruthy();
    expect(day(/, 6 de noviembre: Sub-10 Mañana 16:00: Falta/)).toBeTruthy();
    expect(day(/, 1 de noviembre: sin clases/)).toBeTruthy();
    const today = day(/, 11 de noviembre \(hoy\): Sub-10 Mañana 16:00: Programada/);
    expect(today.getAttribute('aria-current')).toBe('date');
    expect(today.getAttribute('aria-pressed')).toBe('true');
    expect(today.tabIndex).toBe(0);
    expect(day(/, 2 de noviembre/).tabIndex).toBe(-1);

    // only the counts that happened, plus the four main ones
    const counts = screen.getByText('Resumen del mes').closest('section') as HTMLElement;
    expect(within(counts).getByText('Recuperaciones')).toBeTruthy();
    expect(within(counts).getByText('Canceladas')).toBeTruthy();
    expect(within(counts).getByText('Justificadas')).toBeTruthy();
    expect(within(counts).queryByText('Descansos')).toBeNull();

    expect(screen.getByText('Ninguna disponible ahora.')).toBeTruthy();
    expect(screen.getByText('Usada')).toBeTruthy();
    expect(screen.getByText('Usada el 10/11/2026')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Leyenda del calendario' }).children).toHaveLength(9);
  });

  it('spells out the chosen day, with the reason of a cancelled class', async () => {
    renderAdmin(me({ role: 'SITE_ADMIN' }), <StudentCalendar studentId={STUDENT_ID} />, api);
    await screen.findByText('66.7 %');
    fireEvent.click(day(/, 9 de noviembre/));
    expect(day(/, 9 de noviembre/).getAttribute('aria-pressed')).toBe('true');
    const detail = screen.getByText(/lunes, 9 de noviembre/i).parentElement as HTMLElement;
    expect(within(detail).getByText('Cancelada')).toBeTruthy();
    expect(within(detail).getByText(/Sub-10 Mañana · 16:00/)).toBeTruthy();
    expect(within(detail).getByText('Motivo: Lluvia intensa')).toBeTruthy();
  });

  it('moves by keyboard inside the month and changes month with PageUp', async () => {
    const calls = renderAdmin(
      me({ role: 'SITE_ADMIN' }),
      <StudentCalendar studentId={STUDENT_ID} />,
      api,
    );
    await screen.findByText('66.7 %');
    const today = day(/, 11 de noviembre/);
    today.focus();
    fireEvent.keyDown(today, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(day(/, 10 de noviembre/));
    expect(day(/, 10 de noviembre/).tabIndex).toBe(0);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(day(/, 3 de noviembre/));

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'PageUp' });
    expect(await screen.findByText('Octubre 2026')).toBeTruthy();
    await waitFor(() => expect(screen.getByText(/Todavía no hay clases que contar/)).toBeTruthy());
    expect(calls.at(-1)?.path).toBe(`/students/${STUDENT_ID}/calendar?month=2026-10`);
    // the new month takes the focus back
    await waitFor(() =>
      expect(document.activeElement?.getAttribute('data-date')).toBe('2026-10-01'),
    );
    expect(screen.getByText(/Ninguna en este mes/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Este mes' }));
    expect(await screen.findByText('Noviembre 2026')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Este mes' })).toBeNull();
  });

  it('stops at the API range (3 months ahead)', async () => {
    const calls = renderAdmin(
      me({ role: 'SITE_ADMIN' }),
      <StudentCalendar studentId={STUDENT_ID} />,
      (call) =>
        call.path.includes('month=2026-11')
          ? json(NOVEMBER)
          : json({ ...OCTOBER, month: call.path.slice(-7) }),
    );
    await screen.findByText('66.7 %');
    const next = screen.getByRole('button', { name: 'Mes siguiente' }) as HTMLButtonElement;
    for (const title of ['Diciembre 2026', 'Enero 2027', 'Febrero 2027']) {
      fireEvent.click(next);
      expect(await screen.findByText(title)).toBeTruthy();
    }
    await waitFor(() => expect(next.disabled).toBe(true));
    expect(calls.some((c) => c.path.endsWith('month=2027-03'))).toBe(false);
    expect(
      (screen.getByRole('button', { name: 'Mes anterior' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('offers a retry when the month cannot be loaded', async () => {
    let fail = true;
    renderAdmin(me({ role: 'SITE_ADMIN' }), <StudentCalendar studentId={STUDENT_ID} />, () =>
      fail ? problem(500, 'INTERNAL') : json(NOVEMBER),
    );
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    fail = false;
    fireEvent.click(retry);
    expect(await screen.findByText('66.7 %')).toBeTruthy();
  });
});
