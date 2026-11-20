// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoachNotice } from '@/app/(admin)/admin/coach-notice';
import { ChildSchedule } from '@/app/(portal)/portal/alumno/child-schedule';
import { NextClassLine } from '@/components/catalog/next-class-line';
import { group } from '@/test/catalog-fixtures';
import { type ApiCall, json, page, problem } from '@/test/fake-api';
import { me, SITE_A_ID, STUDENT_ID } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { familyApi, PARENT, renderPortal } from '@/test/portal-fixtures';
import { renderAdmin } from '@/test/render-admin';
import { GroupsScreen } from './groups-screen';

const nav = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });
const noCoach = group({ coachName: null, name: 'Sub-8 mañana' });

function groupsApi(call: ApiCall): Response {
  if (call.path.startsWith('/groups?')) {
    return call.path.includes('coach=missing')
      ? json(page([noCoach], 3))
      : json(page([group(), noCoach]));
  }
  return problem(404, 'NOT_FOUND');
}

afterEach(() => {
  resetListState();
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  nav.search = '';
  window.sessionStorage.clear();
});

describe('F16 · coach', () => {
  it('groups list: "Sin profesor" badge, "Prof." label and the coach=missing filter', async () => {
    const calls = renderAdmin(SITE_ADMIN, <GroupsScreen />, groupsApi);
    expect(await screen.findByText('Prof. Carlos Rojas')).toBeTruthy();
    // the badge of the group without a coach + the filter's label
    expect(screen.getAllByText('Sin profesor')).toHaveLength(2);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sin profesor' }));
    await waitFor(() =>
      expect(calls.at(-1)?.path).toBe('/groups?page=1&pageSize=25&status=ACTIVE&coach=missing'),
    );
  });

  it('the dashboard link opens the list already filtered (?profesor=sin)', async () => {
    window.history.replaceState(null, '', '/admin/grupos?profesor=sin');
    const calls = renderAdmin(SITE_ADMIN, <GroupsScreen />, groupsApi);
    await screen.findByText('Sub-8 mañana');
    expect(calls[0]?.path).toBe('/groups?page=1&pageSize=25&status=ACTIVE&coach=missing');
    expect(
      (screen.getByRole('checkbox', { name: 'Sin profesor' }) as HTMLInputElement).checked,
    ).toBe(true);
  });

  it('dashboard notice counts the active groups without a coach of the active site', async () => {
    const calls = renderAdmin(SITE_ADMIN, <CoachNotice />, groupsApi);
    expect(await screen.findByText(/3 grupos activos no tienen profesor/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Completar en Grupos' }).getAttribute('href')).toBe(
      '/admin/grupos?profesor=sin',
    );
    expect(calls[0]?.path).toBe('/groups?page=1&pageSize=1&status=ACTIVE&coach=missing');
    expect(calls[0]?.headers['x-site-id']).toBe(SITE_A_ID);
    cleanup();

    renderAdmin(SITE_ADMIN, <CoachNotice />, () => json(page([], 0)));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText(/sin profesor|no tienen profesor/i)).toBeNull();
  });

  it('portal: "Prof." in the schedule and the next class with its coach', async () => {
    // 17-nov-2026 is a Tuesday: the next Monday class is on 23/11.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-17T09:00:00-05:00'));
    renderPortal(
      PARENT,
      <>
        <NextClassLine studentId={STUDENT_ID} />
        <ChildSchedule studentId={STUDENT_ID} showFees />
      </>,
      familyApi('GUARDIAN'),
    );
    expect(await screen.findByText(/El lunes 23\/11/)).toBeTruthy();
    expect(screen.getAllByText('Prof. Luis Rojas')).toHaveLength(2);
  });
});
