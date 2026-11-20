// @vitest-environment happy-dom
import { StudentCreateSchema } from '@alq/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetPageSizeMemory } from '@/lib/layout/page-size';
import { type ApiCall, json, page, problem } from '@/test/fake-api';
import { me, SITE_A_ID, SITE_B_ID, student, studentSummary } from '@/test/fixtures';
import { resetListState } from '@/test/list-state';
import { renderAdmin } from '@/test/render-admin';
import { StudentsScreen } from './students-screen';

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });

function base(call: ApiCall): Response {
  if (call.path.startsWith('/students?')) return json(page([studentSummary()]));
  if (call.path.startsWith('/guardians/lookup?')) return json({ found: false, guardian: null });
  if (call.method === 'POST' && call.path === '/students') return json(student(), 201);
  return problem(404, 'NOT_FOUND');
}

const byId = (id: string) => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`no #${id}`);
  return element;
};
const setValue = (id: string, value: string) => fireEvent.input(byId(id), { target: { value } });
const choose = (id: string, value: string) => fireEvent.change(byId(id), { target: { value } });

async function openCreate() {
  fireEvent.click(await screen.findByRole('button', { name: /Nuevo alumno/ }));
  const dialog = await screen.findByRole('dialog');
  setValue('new-student-first-name', 'Mateo');
  setValue('new-student-last-name', 'Quispe Huamán');
  setValue('new-student-doc-number', '71234567');
  setValue('new-student-birth', '2015-03-07');
  return dialog;
}

async function searchGuardian(dialog: HTMLElement, document: string) {
  setValue('new-student-guardian-doc-number', document);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Buscar' }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
  resetPageSizeMemory();
  resetListState();
});

describe('StudentsScreen', () => {
  it('lists the active site with x-site-id and opens records by link', async () => {
    const calls = renderAdmin(SITE_ADMIN, <StudentsScreen />, base);
    const link = await screen.findByRole('link', { name: /Mateo Quispe Huamán/ });
    expect(link.getAttribute('href')).toBe(`/admin/alumnos/ficha?id=${studentSummary().id}`);
    const list = calls.find((c) => c.path.startsWith('/students?'));
    expect(list?.path).toBe('/students?page=1&pageSize=25&status=ACTIVE');
    expect(list?.headers['x-site-id']).toBe(SITE_A_ID);
    expect(screen.queryByLabelText('Ver eliminados')).toBeNull();
  });

  it('is read-only for GENERAL_ADMIN; only SYSTEM_ADMIN sees deleted students', async () => {
    renderAdmin(me({ role: 'GENERAL_ADMIN' }), <StudentsScreen />, base);
    expect(await screen.findByText('Mateo Quispe Huamán')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Nuevo alumno/ })).toBeNull();
    cleanup();

    const calls = renderAdmin(me(), <StudentsScreen />, base);
    fireEvent.click(await screen.findByLabelText('Ver eliminados'));
    fireEvent.click(screen.getByRole('button', { name: 'Todos' }));
    await waitFor(() =>
      expect(calls.at(-1)?.path).toBe('/students?page=1&pageSize=25&includeDeleted=true'),
    );
  });

  it('creates a student with a NEW guardian after a lookup that found nobody', async () => {
    const calls = renderAdmin(SITE_ADMIN, <StudentsScreen />, base);
    const dialog = await openCreate();
    await searchGuardian(dialog, '40123456');
    expect(await within(dialog).findByText(/No hay un apoderado con ese documento/)).toBeTruthy();
    setValue('new-student-guardian-first-name', 'Rosa');
    setValue('new-student-guardian-last-name', 'Huamán');
    setValue('new-student-guardian-phone', '964 123 456');
    setValue('new-student-guardian-email', 'rosa@mail.test');
    choose('new-student-guardian-relationship', 'MOTHER');
    fireEvent.click(within(dialog).getByLabelText(/Autoriza el tratamiento de sus datos/));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar alumno' }));

    expect(await screen.findByText(/Se registró a Mateo Quispe Huamán/)).toBeTruthy();
    const lookup = calls.find((c) => c.path.startsWith('/guardians/lookup'));
    expect(lookup?.path).toBe('/guardians/lookup?documentType=DNI&documentNumber=40123456');
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.headers['x-site-id']).toBeUndefined(); // the site travels in the body
    expect(StudentCreateSchema.safeParse(post?.body).success).toBe(true);
    expect(post?.body).toMatchObject({
      siteId: SITE_A_ID,
      documentNumber: '71234567',
      guardians: [
        {
          mode: 'new',
          isPrimary: true,
          relationship: 'MOTHER',
          guardian: { phone: '964123456', dataConsent: true, imageConsent: false },
        },
      ],
    });
  });

  it('F20: titled sections and a hint in the guardian panel until the lookup runs', async () => {
    renderAdmin(SITE_ADMIN, <StudentsScreen />, base);
    const dialog = await openCreate();
    expect(within(dialog).getByRole('group', { name: 'Alumno' })).toBeTruthy();
    const guardian = within(dialog).getByRole('group', { name: 'Apoderado principal' });
    expect(guardian.className).toContain('bg-mist/60');
    expect(
      within(guardian).getByText(/Busca al apoderado por su documento\. Si aún no/),
    ).toBeTruthy();
    // the visible label is short; the accessible name still says whose document it is
    expect(within(guardian).getByLabelText('Número de documento del apoderado').id).toBe(
      'new-student-guardian-doc-number',
    );
    await searchGuardian(dialog, '40123456');
    await within(dialog).findByText(/No hay un apoderado con ese documento/);
    expect(
      within(guardian).queryByText(/Busca al apoderado por su documento\. Si aún no/),
    ).toBeNull();
    expect(within(dialog).getByLabelText('Observaciones (opcional)')).toBeTruthy();
  });

  it('links an EXISTING guardian by document, never by id', async () => {
    const calls = renderAdmin(SITE_ADMIN, <StudentsScreen />, (call) =>
      call.path.startsWith('/guardians/lookup')
        ? json({ found: true, guardian: { firstName: 'Rosa', lastName: 'Huamán' } })
        : base(call),
    );
    const dialog = await openCreate();
    await searchGuardian(dialog, '40123456');
    expect(await within(dialog).findByText('Rosa Huamán')).toBeTruthy();
    expect(document.getElementById('new-student-guardian-first-name')).toBeNull();
    choose('new-student-guardian-relationship', 'MOTHER');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar alumno' }));
    await screen.findByText(/Se registró a/);
    const body = calls.find((c) => c.method === 'POST')?.body as { guardians: unknown[] };
    expect(body.guardians).toEqual([
      {
        mode: 'existing',
        documentType: 'DNI',
        documentNumber: '40123456',
        relationship: 'MOTHER',
        isPrimary: true,
        receivesNotifications: true,
      },
    ]);
  });

  it('asks for the lookup first and resets it when the document changes', async () => {
    const calls = renderAdmin(SITE_ADMIN, <StudentsScreen />, (call) =>
      call.path.startsWith('/guardians/lookup')
        ? json({ found: true, guardian: { firstName: 'Rosa', lastName: 'Huamán' } })
        : base(call),
    );
    const dialog = await openCreate();
    choose('new-student-guardian-relationship', 'MOTHER');
    setValue('new-student-guardian-doc-number', '40123456');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar alumno' }));
    expect(
      await within(dialog).findByText('Busca al apoderado por su documento antes de continuar.'),
    ).toBeTruthy();
    await searchGuardian(dialog, '40123456');
    await within(dialog).findByText('Rosa Huamán');
    setValue('new-student-guardian-doc-number', '40123457');
    expect(within(dialog).queryByText('Rosa Huamán')).toBeNull();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('marks duplicate documents on their own field', async () => {
    let code = 'STUDENT_ALREADY_EXISTS';
    renderAdmin(SITE_ADMIN, <StudentsScreen />, (call) =>
      call.method === 'POST' ? problem(409, code) : base(call),
    );
    const dialog = await openCreate();
    await searchGuardian(dialog, '40123456');
    await within(dialog).findByText(/No hay un apoderado/);
    setValue('new-student-guardian-first-name', 'Rosa');
    setValue('new-student-guardian-last-name', 'Huamán');
    setValue('new-student-guardian-phone', '964123456');
    setValue('new-student-guardian-email', 'rosa@mail.test');
    choose('new-student-guardian-relationship', 'MOTHER');
    fireEvent.click(within(dialog).getByLabelText(/Autoriza el tratamiento/));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar alumno' }));
    await waitFor(() =>
      expect(byId('new-student-doc-number').getAttribute('aria-invalid')).toBe('true'),
    );
    code = 'GUARDIAN_ALREADY_EXISTS';
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar alumno' }));
    await waitFor(() =>
      expect(byId('new-student-guardian-doc-number').getAttribute('aria-invalid')).toBe('true'),
    );
    expect(within(dialog).getAllByText(/Búscalo para vincularlo/).length).toBeGreaterThan(0);
  });

  it('asks for the site when "all sites" is selected', async () => {
    const two = me({
      role: 'SITE_ADMIN',
      sites: [
        { id: SITE_A_ID, code: 'LIM-01', name: 'Lima Centro' },
        { id: SITE_B_ID, code: 'LIM-02', name: 'San Borja' },
      ],
    });
    const calls = renderAdmin(two, <StudentsScreen />, base);
    expect(await screen.findByText('LIM-01')).toBeTruthy(); // site badge in "all sites"
    expect(calls[0]?.headers['x-site-id']).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: /Nuevo alumno/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar alumno' }));
    expect(await within(dialog).findByText('Elige el local.')).toBeTruthy();
  });
});

describe('StudentsScreen rows per page (F18)', () => {
  it('asks the API for 50 rows from page 1 and remembers the choice', async () => {
    const many = (call: ApiCall) =>
      call.path.startsWith('/students?') ? json(page([studentSummary()], 120)) : base(call);
    const calls = renderAdmin(SITE_ADMIN, <StudentsScreen />, many);
    expect(await screen.findByText('1–25 de 120')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    await waitFor(() => expect(calls.at(-1)?.path).toContain('page=2&pageSize=25'));
    fireEvent.change(screen.getByLabelText(/Mostrar/), { target: { value: '50' } });
    await waitFor(() =>
      expect(calls.at(-1)?.path).toBe('/students?page=1&pageSize=50&status=ACTIVE'),
    );
    expect(window.localStorage.getItem('alq-page-size')).toBe('50');
  });
});

describe('StudentsScreen page and filters in the URL (F19)', () => {
  const many = (call: ApiCall) =>
    call.path.startsWith('/students?') ? json(page([studentSummary()], 120)) : base(call);

  it('keeps page and filters in the URL and restores them when the list opens again', async () => {
    const calls = renderAdmin(SITE_ADMIN, <StudentsScreen />, many);
    await screen.findByText('1–25 de 120');
    fireEvent.click(screen.getByRole('button', { name: 'Suspendidos' }));
    await waitFor(() => expect(window.location.search).toBe('?estado=SUSPENDED'));
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    await waitFor(() => expect(window.location.search).toBe('?estado=SUSPENDED&pagina=2'));
    await waitFor(() =>
      expect(calls.at(-1)?.path).toContain('page=2&pageSize=25&status=SUSPENDED'),
    );

    // "Atrás" from a record: the list mounts again with the same URL
    cleanup();
    const again = renderAdmin(SITE_ADMIN, <StudentsScreen />, many);
    await waitFor(() =>
      expect(again[0]?.path).toBe('/students?page=2&pageSize=25&status=SUSPENDED'),
    );
    expect(
      (await screen.findByRole('button', { name: 'Suspendidos' })).getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('keeps the search text out of the URL (names and DNI of minors) but restores it', async () => {
    renderAdmin(SITE_ADMIN, <StudentsScreen />, many);
    await screen.findByText('1–25 de 120');
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    await waitFor(() => expect(window.location.search).toBe('?pagina=2'));
    fireEvent.input(screen.getByLabelText('Buscar alumno por nombre o documento'), {
      target: { value: '71234567' },
    });
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(window.location.href).not.toContain('71234567');
    expect(window.sessionStorage.getItem('alq-q:alumnos')).toBe('71234567');

    cleanup();
    const again = renderAdmin(SITE_ADMIN, <StudentsScreen />, many);
    await waitFor(() => expect(again.at(-1)?.path).toContain('q=71234567'));
    expect(
      (screen.getByLabelText('Buscar alumno por nombre o documento') as HTMLInputElement).value,
    ).toBe('71234567');
  });

  it('falls back to the defaults with invalid or edited values', async () => {
    window.history.replaceState(null, '', '/?estado=HACKED&pagina=-3&uniforme=si');
    const calls = renderAdmin(SITE_ADMIN, <StudentsScreen />, base);
    await waitFor(() => expect(calls[0]?.path).toBe('/students?page=1&pageSize=25&status=ACTIVE'));
  });

  it('jumps to the last page when the page in the URL is past the end', async () => {
    window.history.replaceState(null, '', '/?pagina=9');
    const calls = renderAdmin(SITE_ADMIN, <StudentsScreen />, many);
    await waitFor(() => expect(calls.at(-1)?.path).toContain('page=5&pageSize=25'));
    expect(window.location.search).toBe('?pagina=5');
  });
});
