// @vitest-environment happy-dom
import type { RetentionUpcomingDto, RetentionUpcomingStudentDto } from '@alq/shared';
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { type ApiCall, json, problem } from '@/test/fake-api';
import { me, SITE_A_ID, STUDENT_ID } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { renderAdmin } from '@/test/render-admin';
import { RetentionScreen } from './retention-screen';

function item(over: Partial<RetentionUpcomingStudentDto> = {}): RetentionUpcomingStudentDto {
  return {
    id: STUDENT_ID,
    firstName: 'Mateo',
    lastName: 'Quispe Huamán',
    documentMasked: '*****678',
    site: { id: SITE_A_ID, code: 'L1', name: 'Local Centro' },
    state: 'WITHDRAWN',
    leftOn: '2024-12-10',
    noticedOn: '2026-11-10',
    anonymizeOn: '2026-12-10',
    guardians: [
      { id: 'g1', firstName: 'Rosa', lastName: 'Huamán', goesToo: true },
      { id: 'g2', firstName: 'Juan', lastName: 'Quispe', goesToo: false },
    ],
    ...over,
  };
}

function upcoming(
  items: RetentionUpcomingStudentDto[],
  total = items.length,
): RetentionUpcomingDto {
  return { today: '2026-11-23', items, page: 1, pageSize: 25, total };
}

function api(body: RetentionUpcomingDto | Response) {
  return (call: ApiCall): Response => {
    if (!call.path.startsWith('/retention/upcoming?')) return problem(404, 'NOT_FOUND');
    return body instanceof Response ? body : json(body);
  };
}

afterEach(() => {
  resetListState();
  cleanup();
});

describe('F24 · datos por anonimizar', () => {
  it('is for the system and general admins only (no request for the site admin)', async () => {
    const calls = renderAdmin(me({ role: 'SITE_ADMIN' }), <RetentionScreen />, api(upcoming([])));
    expect(screen.getByRole('heading', { name: 'Sin acceso' })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 10));
    expect(calls).toHaveLength(0);
    cleanup();
    renderAdmin(me({ role: 'GENERAL_ADMIN' }), <RetentionScreen />, api(upcoming([])));
    expect(await screen.findByText(/No hay alumnos por anonimizar/)).toBeTruthy();
  });

  it('lists who, when, and the guardians that go too or stay', async () => {
    const calls = renderAdmin(
      me(),
      <RetentionScreen />,
      api(
        upcoming([
          item(),
          item({
            id: '0190a000-0000-7000-8000-0000000000e2',
            firstName: 'Lucía',
            state: 'DELETED',
            noticedOn: null,
            anonymizeOn: '2026-12-23',
            guardians: [],
          }),
        ]),
      ),
    );
    expect(await screen.findByText('2 alumnos por anonimizar')).toBeTruthy();
    const [first, second] = screen.getAllByRole('listitem') as [HTMLElement, HTMLElement];
    const one = within(first);
    expect(one.getByRole('link', { name: 'Quispe Huamán, Mateo' }).getAttribute('href')).toBe(
      `/admin/alumnos/ficha?id=${STUDENT_ID}`,
    );
    expect(one.getByText('*****678')).toBeTruthy();
    expect(one.getByText('Retirado')).toBeTruthy();
    expect(one.getByText(/Baja el 10\/12\/2024 · Aviso enviado el 10\/11\/2026/)).toBeTruthy();
    expect(one.getByText('en 17 días')).toBeTruthy();
    expect(one.getByText('También se anonimiza: Rosa Huamán')).toBeTruthy();
    expect(one.getByText(/Se conserva .*: Juan Quispe/)).toBeTruthy();
    expect(one.getByText(/cámbialo a Activo antes de esa fecha/)).toBeTruthy();
    const two = within(second);
    expect(two.getByText('Eliminado')).toBeTruthy();
    expect(two.getByText(/El aviso se enviará en la próxima revisión diaria/)).toBeTruthy();
    expect(two.getByText(/restáuralo y déjalo Activo/)).toBeTruthy();
    expect(two.getByText('en 30 días')).toBeTruthy();
    expect(calls[0]?.path).toBe('/retention/upcoming?page=1&pageSize=25');
  });

  it('shows the API error', async () => {
    renderAdmin(me(), <RetentionScreen />, api(problem(403, 'FORBIDDEN')));
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
