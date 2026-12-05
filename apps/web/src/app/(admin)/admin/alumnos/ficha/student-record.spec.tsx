// @vitest-environment happy-dom
import { StudentGuardianInputSchema } from '@alq/shared';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ApiCall, json, noContent, problem } from '@/test/fake-api';
import { GUARDIAN_2_ID, GUARDIAN_ID, me, STUDENT_ID, student, studentLink } from '@/test/fixtures';
import { openMenuItem, renderAdmin } from '@/test/render-admin';
import { mockViewport } from '@/test/viewport';
import { linkActions } from './student-guardians';
import { StudentRecordPage } from './student-record';

const nav = vi.hoisted(() => ({ search: '', push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push }),
}));

const SITE_ADMIN = me({ role: 'SITE_ADMIN' });
const TEMP = 'Kp7mQ2xV9tRz4wNb';
const TWO = student({
  guardians: [
    studentLink(),
    studentLink({
      guardianId: GUARDIAN_2_ID,
      firstName: 'Juan',
      lastName: 'Quispe',
      relationship: 'FATHER',
      isPrimary: false,
      imageConsent: false,
    }),
  ],
});

function base(call: ApiCall): Response {
  if (call.path === `/students/${STUDENT_ID}`) return json(TWO);
  return problem(404, 'NOT_FOUND');
}

beforeEach(() => {
  nav.search = `id=${STUDENT_ID}`;
  nav.push.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('linkActions', () => {
  it('follows the API rules: promote only non-primary, keep at least one guardian', () => {
    const [primary, other] = TWO.guardians;
    if (!primary || !other) throw new Error('fixture');
    expect(linkActions(primary, 2)).toEqual(['edit', 'remove']);
    expect(linkActions(other, 2)).toEqual(['edit', 'promote', 'remove']);
    expect(linkActions(primary, 1)).toEqual(['edit']);
  });
});

describe('StudentRecordPage', () => {
  it('never calls the API with an invalid id', () => {
    nav.search = 'id=../../users';
    const calls = renderAdmin(SITE_ADMIN, <StudentRecordPage />, base);
    expect(screen.getByText(/No encontramos a este alumno/)).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('treats 404 (missing or out of scope) as not found', async () => {
    const calls = renderAdmin(SITE_ADMIN, <StudentRecordPage />, () => problem(404, 'NOT_FOUND'));
    expect(await screen.findByText(/No encontramos a este alumno/)).toBeTruthy();
    expect(calls[0]?.headers['x-site-id']).toBeUndefined(); // a record is scoped by role
  });

  it('shows the record read-only for GENERAL_ADMIN', async () => {
    renderAdmin(me({ role: 'GENERAL_ADMIN' }), <StudentRecordPage />, base);
    expect(await screen.findByRole('heading', { name: 'Mateo Quispe Huamán' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Rosa Huamán' }).getAttribute('href')).toBe(
      `/admin/apoderados/ficha?id=${GUARDIAN_ID}`,
    );
    expect(screen.queryByRole('button', { name: /Editar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Agregar apoderado/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Acciones para/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Subir foto/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Crear cuenta/ })).toBeNull();
  });

  it('edits with the changed fields only and skips unchanged edits', async () => {
    const calls = renderAdmin(SITE_ADMIN, <StudentRecordPage />, (call) =>
      call.method === 'PATCH' ? json({ ...TWO, status: 'WITHDRAWN' }) : base(call),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Editar/ }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: /Editar/ }));
    dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Estado'), { target: { value: 'WITHDRAWN' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText(/Se guardaron los cambios/)).toBeTruthy();
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.path).toBe(`/students/${STUDENT_ID}`);
    expect(patch?.body).toEqual({ status: 'WITHDRAWN' });
  });

  it('promotes and removes guardians through the link endpoints', async () => {
    const calls = renderAdmin(SITE_ADMIN, <StudentRecordPage />, (call) => {
      if (call.method === 'PATCH') return json(TWO);
      if (call.method === 'DELETE') return noContent();
      return base(call);
    });
    await openMenuItem('Acciones para Juan Quispe', 'Hacer principal');
    let dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hacer principal' }));
    expect(await screen.findByText(/es ahora el apoderado principal/)).toBeTruthy();
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({
      path: `/students/${STUDENT_ID}/guardians/${GUARDIAN_2_ID}`,
      body: { isPrimary: true },
    });

    await openMenuItem('Acciones para Juan Quispe', 'Quitar de este alumno');
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Quitar' }));
    expect(await screen.findByText(/Se quitó a Juan Quispe/)).toBeTruthy();
    expect(calls.find((c) => c.method === 'DELETE')?.path).toBe(
      `/students/${STUDENT_ID}/guardians/${GUARDIAN_2_ID}`,
    );
  });

  it('adds a guardian found by document', async () => {
    const calls = renderAdmin(SITE_ADMIN, <StudentRecordPage />, (call) => {
      if (call.path.startsWith('/guardians/lookup')) {
        return json({ found: true, guardian: { firstName: 'Ana', lastName: 'Rojas' } });
      }
      if (call.method === 'POST') return json(TWO, 201);
      return base(call);
    });
    fireEvent.click(await screen.findByRole('button', { name: /Agregar apoderado/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.input(within(dialog).getByLabelText('Número de documento del apoderado'), {
      target: { value: '41234567' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Buscar' }));
    await within(dialog).findByText('Ana Rojas');
    fireEvent.change(within(dialog).getByLabelText('Parentesco'), {
      target: { value: 'GRANDPARENT' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Agregar apoderado' }));
    expect(await screen.findByText('Se agregó el apoderado.')).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.path).toBe(`/students/${STUDENT_ID}/guardians`);
    expect(StudentGuardianInputSchema.safeParse(post?.body).success).toBe(true);
    expect(post?.body).toMatchObject({ mode: 'existing', documentNumber: '41234567' });
  });

  it('creates the portal account and shows the temporary password once', async () => {
    const calls = renderAdmin(SITE_ADMIN, <StudentRecordPage />, (call) =>
      call.method === 'POST'
        ? json(
            {
              account: {
                userId: 'u1',
                username: '71234567',
                status: 'ACTIVE',
                mustChangePassword: true,
                lastLoginAt: null,
              },
              temporaryPassword: TEMP,
            },
            201,
          )
        : base(call),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Crear cuenta/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Crear cuenta' }));
    expect((await screen.findByLabelText('Contraseña temporal')).textContent).toBe(TEMP);
    expect(screen.getByText('Usuario: 71234567')).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.path).toBe(`/students/${STUDENT_ID}/account`);
    fireEvent.click(screen.getByRole('button', { name: /Listo, ya la entregué/ }));
    await waitFor(() => expect(screen.queryByText(TEMP)).toBeNull());
  });

  it('only offers the account to active students and the photo with an image consent', async () => {
    const suspended = student({
      status: 'SUSPENDED',
      guardians: [studentLink({ imageConsent: false })],
    });
    // B20: only the student route answers the student; the rest (enrollments, billing…) 404 as
    // in `base`, so no section receives a student where it expects a page of items.
    renderAdmin(SITE_ADMIN, <StudentRecordPage />, (call) =>
      call.path === `/students/${STUDENT_ID}` ? json(suspended) : base(call),
    );
    const create = await screen.findByRole('button', { name: /Crear cuenta/ });
    expect(create.hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(/Solo los alumnos activos/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Subir foto/ }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(/un apoderado debe autorizar el uso de su imagen/)).toBeTruthy();
  });

  it('loads the photo from a signed URL and refuses unsafe ones', async () => {
    const withPhoto = student({ hasPhoto: true });
    let url = 'https://abc.supabase.co/storage/v1/object/sign/student-photos/x.jpg?token=t';
    // B20: the student only on its own route (the rest as in `base`): this test waits 20 ms, enough
    // for the enrollments list to get a student instead of a page (TypeError reading `length`).
    const handler = (call: ApiCall) => {
      if (call.path.endsWith('/photo-url')) return json({ url, expiresAt: '2099-01-01T00:00:00Z' });
      return call.path === `/students/${STUDENT_ID}` ? json(withPhoto) : base(call);
    };
    renderAdmin(SITE_ADMIN, <StudentRecordPage />, handler);
    const img = await screen.findByRole('img', { name: 'Foto de Mateo Quispe Huamán' });
    expect(img.getAttribute('src')).toBe(url);
    expect(img.getAttribute('referrerpolicy')).toBe('no-referrer');
    cleanup();

    url = 'javascript:alert(1)';
    renderAdmin(SITE_ADMIN, <StudentRecordPage />, handler);
    await screen.findByRole('heading', { name: 'Mateo Quispe Huamán' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole('img', { name: /Foto de/ })).toBeNull();
  });

  it('goes back to the list after deleting; SYSTEM_ADMIN restores a deleted one', async () => {
    renderAdmin(SITE_ADMIN, <StudentRecordPage />, (call) =>
      call.method === 'DELETE' ? noContent() : base(call),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Eliminar/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Eliminar' }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/admin/alumnos'));
    cleanup();

    const deleted = student({ deletedAt: '2026-11-08T15:00:00Z' });
    const calls = renderAdmin(me(), <StudentRecordPage />, (call) => {
      if (call.method === 'POST') return json({ ...deleted, deletedAt: null });
      return call.path === `/students/${STUDENT_ID}` ? json(deleted) : base(call);
    });
    expect(await screen.findByText(/Este alumno fue eliminado/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Editar/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Restaurar/ }));
    const confirm = await screen.findByRole('dialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Restaurar' }));
    expect(await screen.findByText(/Se restauró a/)).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.path).toBe(`/students/${STUDENT_ID}/restore`);
  });
});

describe('StudentRecordPage layout (F18 · F35)', () => {
  const columns = (layout: string) => {
    const grid = document.querySelector(`[data-layout="${layout}"]`);
    if (!grid) throw new Error(`no ${layout} layout`);
    return Array.from(grid.children) as HTMLElement[];
  };
  const withCalendar = (call: ApiCall): Response =>
    call.path.startsWith(`/students/${STUDENT_ID}/calendar?month=`)
      ? json({
          studentId: STUDENT_ID,
          month: call.path.slice(-7),
          today: `${call.path.slice(-7)}-05`,
          days: [],
          summary: {
            expected: 0,
            present: 0,
            late: 0,
            absent: 0,
            excused: 0,
            makeup: 0,
            leave: 0,
            cancelled: 0,
            rate: null,
          },
          makeups: [],
        })
      : base(call);
  const header = () => screen.getByRole('region', { name: 'Datos del alumno' }) as HTMLElement;

  it('family, portal and QR are mini cards of the header on every width', async () => {
    mockViewport(390);
    renderAdmin(SITE_ADMIN, <StudentRecordPage />, withCalendar);
    await screen.findByRole('heading', { name: 'Mateo Quispe Huamán' });
    expect(within(header()).getByRole('link', { name: 'Rosa Huamán' })).toBeTruthy();
    expect(within(header()).getByRole('heading', { name: 'Cuenta del portal' })).toBeTruthy();
    expect(within(header()).getByRole('heading', { name: 'Código QR de asistencia' })).toBeTruthy();
  });

  it('phone and small laptop windows: one column, money first and the calendar after the enrollment', async () => {
    mockViewport(1024);
    renderAdmin(SITE_ADMIN, <StudentRecordPage />, withCalendar);
    await screen.findByRole('heading', { name: 'Mateo Quispe Huamán' });
    const cards = columns('narrow');
    expect(
      within(cards[0] as HTMLElement).getByRole('heading', { name: /Cuotas y pagos/ }),
    ).toBeTruthy();
    expect(
      within(cards[1] as HTMLElement).getByRole('heading', { name: /Grupos y cuotas/ }),
    ).toBeTruthy();
    expect(
      within(cards[2] as HTMLElement).getByRole('heading', { name: 'Calendario de asistencia' }),
    ).toBeTruthy();
    expect(screen.queryByRole('complementary', { name: 'Calendario del alumno' })).toBeNull();
  });

  it('1366 px laptop: the work column and the calendar panel on the right', async () => {
    mockViewport(1366);
    renderAdmin(SITE_ADMIN, <StudentRecordPage />, withCalendar);
    await screen.findByRole('heading', { name: 'Mateo Quispe Huamán' });
    const [main, panel] = columns('wide');
    expect(columns('wide')).toHaveLength(2);
    expect(panel?.tagName).toBe('ASIDE');
    expect(panel?.className).toContain('sticky');
    expect(
      within(panel as HTMLElement).getByRole('heading', { name: 'Calendario de asistencia' }),
    ).toBeTruthy();
    expect(await within(panel as HTMLElement).findByText('Resumen del mes')).toBeTruthy();
    expect(within(main as HTMLElement).getByRole('heading', { name: /Asistencias/ })).toBeTruthy();
    expect(within(main as HTMLElement).queryByRole('link', { name: 'Rosa Huamán' })).toBeNull();
  });

  it('1920 px monitor: a wider panel; resizing back keeps one copy of each section', async () => {
    const viewport = mockViewport(1920);
    renderAdmin(SITE_ADMIN, <StudentRecordPage />, withCalendar);
    await screen.findByRole('heading', { name: 'Mateo Quispe Huamán' });
    expect(columns('xwide')).toHaveLength(2);
    act(() => viewport.resize(800));
    expect(document.querySelector('[data-layout="xwide"]')).toBeNull();
    expect(document.querySelector('[data-layout="narrow"]')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Rosa Huamán' })).toHaveLength(1);
    expect(screen.getAllByRole('heading', { name: 'Calendario de asistencia' })).toHaveLength(1);
  });
});
