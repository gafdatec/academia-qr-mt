// @vitest-environment happy-dom
import {
  AcademyProfileInputSchema,
  BRAND,
  type LegalAcceptanceDto,
  LicenseActivateSchema,
  type SubscriptionDetailDto,
  type SubscriptionStatusDto,
} from '@alq/shared';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ApiCall, json, problem } from '@/test/fake-api';
import { me } from '@/test/fixtures';
import { renderAdmin, typeInto } from '@/test/render-admin';
import {
  academyProfile,
  legalPreview,
  subscriptionDetail,
  subscriptionStatus,
} from '@/test/subscription-fixtures';
import { MyPlanScreen } from './my-plan-screen';

const OWNER = me({ role: 'SYSTEM_ADMIN', sites: [] });
const TOKEN = 'ALQL1.eyJ2IjoxfQ.c2lnbmF0dXJl';

interface Setup {
  status?: SubscriptionStatusDto;
  profile?: ReturnType<typeof academyProfile> | null;
  preview?: ReturnType<typeof legalPreview>;
  activate?: (call: ApiCall) => Response;
  acceptances?: LegalAcceptanceDto[];
}

function api(setup: Setup = {}) {
  const status = setup.status ?? subscriptionStatus();
  let profile = setup.profile === undefined ? academyProfile() : setup.profile;
  return (call: ApiCall): Response => {
    if (call.path === '/subscription/status') return json(status);
    if (call.path === '/subscription') {
      return json(subscriptionDetail({ status, ...(fakeDetail ?? {}) }));
    }
    if (call.path === '/academy-profile' && call.method === 'GET') return json({ profile });
    if (call.path === '/academy-profile' && call.method === 'PUT') {
      profile = academyProfile();
      return json({ profile });
    }
    if (call.path === '/legal/acceptances' && call.method === 'GET') {
      return json(setup.acceptances ?? []);
    }
    if (call.path === '/legal/preview') return json(setup.preview ?? legalPreview());
    if (call.path === '/subscription/license') {
      return setup.activate
        ? setup.activate(call)
        : json({ activated: true, status, acceptanceIds: ['a1'] });
    }
    if (call.path === '/legal/acceptances') {
      return json({ acceptanceIds: ['a2'], status: { ...status, legalPending: false } });
    }
    return problem(404, 'NOT_FOUND');
  };
}

let fakeDetail: Partial<SubscriptionDetailDto> | null = null;

const activateButton = (dialog: HTMLElement) =>
  within(dialog).getByRole('button', { name: 'Activar licencia' }) as HTMLButtonElement;

afterEach(() => {
  fakeDetail = null;
  cleanup();
  vi.unstubAllGlobals();
});

describe('MyPlanScreen (F22)', () => {
  it('shows plan, state, students used and the catalog with IGV', async () => {
    const calls = renderAdmin(OWNER, <MyPlanScreen />, api());
    expect(await screen.findByRole('heading', { name: 'Plan Básico' })).toBeTruthy();
    expect(screen.getByText('Activa')).toBeTruthy();
    expect(screen.getByText('40 de 80 alumnos')).toBeTruthy();
    expect(
      screen.getByRole('meter', { name: 'Alumnos usados del plan' }).getAttribute('aria-valuenow'),
    ).toBe('40');
    const basic = screen.getByRole('listitem', { name: 'Plan Básico' });
    // B36: prices with IGV included (no "+ IGV" line).
    expect(within(basic).getByText('S/ 89.00')).toBeTruthy();
    expect(within(basic).queryByText(/\+ IGV/)).toBeNull();
    expect(within(basic).getByText(/Anual: S\/ 890.00 con IGV/)).toBeTruthy();
    // F37: the note under the plans says the prices are final and what the receipt shows.
    expect(
      screen.getByText(/Precios finales con IGV incluido; la boleta o factura de Gafda/),
    ).toBeTruthy();
    expect(within(basic).getByText('Tu plan')).toBeTruthy();
    expect(screen.getByText('academia-demo')).toBeTruthy();
    expect(screen.getByText(/Gafda E\.I\.R\.L\. · RUC 20612538086/)).toBeTruthy();
    expect(calls.every((c) => c.headers['x-site-id'] === undefined)).toBe(true);
  });

  it('B30 · shows the published catalog of Gafda and its scheduled change with IGV', async () => {
    fakeDetail = {
      catalog: [
        {
          plan: 'BASIC',
          name: 'Básico',
          studentLimit: 100,
          monthlyPrice: '79.00',
          annualPrice: '790.00',
        },
        {
          plan: 'STANDARD',
          name: 'Estándar',
          studentLimit: 300,
          monthlyPrice: '129.00',
          annualPrice: '1290.00',
        },
        {
          plan: 'MULTISITE',
          name: 'Ilimitado',
          studentLimit: null,
          monthlyPrice: '199.00',
          annualPrice: '1990.00',
        },
      ],
      scheduledPrices: [
        { plan: 'BASIC', period: 'MONTHLY', price: '89.00', validFrom: '2027-01-01' },
      ],
      catalogVersion: 4,
    };
    renderAdmin(OWNER, <MyPlanScreen />, api());
    const basic = await screen.findByRole('listitem', { name: 'Plan Básico' });
    expect(within(basic).getByText('Hasta 100 alumnos')).toBeTruthy();
    expect(within(basic).getByText(/Desde el 01\/01\/2027: S\/ 89.00 al mes con IGV/)).toBeTruthy();
    const standard = screen.getByRole('listitem', { name: 'Plan Estándar' });
    expect(within(standard).getByText('Hasta 300 alumnos')).toBeTruthy();
    expect(within(standard).queryByText(/Desde el/)).toBeNull();
  });

  it('offers each higher plan its own WhatsApp and email request; lower plans at renewal', async () => {
    renderAdmin(
      OWNER,
      <MyPlanScreen />,
      api({ status: subscriptionStatus({ plan: 'STANDARD', studentLimit: 250 }) }),
    );
    const multi = await screen.findByRole('listitem', { name: 'Plan Ilimitado' });
    const wa = within(multi).getByRole('link', { name: 'Mejorar a Ilimitado por WhatsApp' });
    const href = wa.getAttribute('href') ?? '';
    expect(href.startsWith('https://wa.me/51916501927?text=')).toBe(true);
    // Intl prints "S/" with a no-break space
    expect(decodeURIComponent(href.split('text=')[1] ?? '').replaceAll('\u00a0', ' ')).toBe(
      // B26: the academy brand (BRAND.name), so an academy branch keeps this spec green.
      `Hola, soy de ${BRAND.name} (instalación academia-demo). Quiero cambiar del plan Estándar al plan Ilimitado (alumnos sin límite, S/ 229.00 al mes con IGV).`,
    );
    expect(wa.getAttribute('rel')).toBe('noopener noreferrer');
    const mail = within(multi).getByRole('link', { name: 'Mejorar a Ilimitado por correo' });
    expect(mail.getAttribute('href')).toContain(
      'mailto:gafdatec@example.com?subject=Mejorar%20al%20plan%20Ilimitado',
    );
    const basic = screen.getByRole('listitem', { name: 'Plan Básico' });
    expect(within(basic).queryByRole('link')).toBeNull();
    expect(within(basic).getByText(/pídelo a Acadexy al renovar/)).toBeTruthy();
    const standard = screen.getByRole('listitem', { name: 'Plan Estándar' });
    expect(within(standard).queryByRole('link')).toBeNull();
  });

  it('marks the license in force green, about to end amber and old ones red', async () => {
    const license = (id: string, startsAt: string, paidUntil: string) => ({
      id,
      licenseId: id,
      plan: 'BASIC' as const,
      studentLimit: 80,
      period: 'MONTHLY' as const,
      startsAt,
      paidUntil,
      graceDays: 7,
      issuedAt: `${startsAt}T15:00:00.000Z`,
      activatedAt: `${startsAt}T15:00:00.000Z`,
      activatedBy: null,
    });
    const licenses = [
      license('l2', '2026-11-01', '2099-12-31'),
      license('l1', '2020-01-01', '2020-01-31'),
    ];
    const status = subscriptionStatus({ daysLeft: 3 });
    fakeDetail = { status, licenses };
    renderAdmin(OWNER, <MyPlanScreen />, api({ status }));
    const badges = await screen.findAllByTestId('license-badge');
    expect(badges.map((b) => b.textContent)).toEqual(['Vence en 3 días', 'Vencida']);
    expect(badges[0]?.className).toContain('text-warning');
    expect(badges[1]?.className).toContain('text-danger');
  });

  it('gives the site admin the status only (no details, no activation)', async () => {
    const calls = renderAdmin(me({ role: 'SITE_ADMIN' }), <MyPlanScreen />, api());
    expect(await screen.findByText('40 de 80 alumnos')).toBeTruthy();
    expect(screen.getByText(/lo gestiona el administrador del sistema/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Activar licencia/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /por WhatsApp/ })).toBeNull();
    expect(calls.map((c) => c.path)).toEqual(['/subscription/status']);
  });

  it('asks for the billing data before activating, then saves it with PUT', async () => {
    const calls = renderAdmin(OWNER, <MyPlanScreen />, api({ profile: null }));
    fireEvent.click(await screen.findByRole('button', { name: /Activar licencia/ }));
    let dialog = await screen.findByRole('dialog', { name: 'Activar licencia' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Completar datos' }));
    dialog = await screen.findByRole('dialog', { name: 'Datos de facturación y contrato' });
    typeInto('Nombre completo', 'Rosa Quispe Huamán', dialog);
    typeInto('Número', '1234', dialog);
    typeInto('Dirección', 'Jr. Lima 123, El Tambo, Huancayo, Junín', dialog);
    typeInto('Correo', 'rosa@example.com', dialog);
    typeInto('Teléfono', '964123456', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar datos' }));
    expect(await within(dialog).findByText('El DNI tiene 8 dígitos.')).toBeTruthy();
    // F32 fix 1: no "Dígito" field anymore.
    expect(within(dialog).queryByLabelText('Dígito')).toBeNull();
    typeInto('Número', '12345678', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar datos' }));
    expect(await screen.findByText(/Ya puedes activar la licencia/)).toBeTruthy();
    const put = calls.find((c) => c.method === 'PUT');
    expect(put?.body).toMatchObject({ documentType: 'DNI', documentNumber: '12345678' });
    expect(put?.body).not.toHaveProperty('documentCheck');
    expect(AcademyProfileInputSchema.safeParse(put?.body).success).toBe(true);
  });

  it('activates with the cleaned text and the hash of every document shown', async () => {
    const calls = renderAdmin(OWNER, <MyPlanScreen />, api());
    fireEvent.click(await screen.findByRole('button', { name: /Activar licencia/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Activar licencia' });
    await within(dialog).findByRole('region', { name: 'Términos y condiciones del servicio' });
    // the legal text is shown as escaped HTML: bold works, typed tags do not
    expect(dialog.querySelector('[role="document"] strong')?.textContent).toBe('prueba');
    expect(dialog.querySelector('[role="document"] b')).toBeNull();
    typeInto('Texto de la licencia', ` ${TOKEN.slice(0, 12)}\n${TOKEN.slice(12)} `, dialog);
    expect(activateButton(dialog).disabled).toBe(true);
    for (const box of within(dialog).getAllByRole('checkbox')) fireEvent.click(box);
    expect(activateButton(dialog).disabled).toBe(false);
    fireEvent.click(activateButton(dialog));
    expect(
      await screen.findByText('Licencia activada: plan Básico pagado hasta el 31/12/2026.'),
    ).toBeTruthy();
    const post = calls.find((c) => c.path === '/subscription/license');
    expect(post?.body).toEqual({
      token: TOKEN,
      acceptances: [
        { documentId: 'terms', version: '1.0', contentHash: '1'.repeat(64) },
        { documentId: 'dpa', version: '1.0', contentHash: '2'.repeat(64) },
        { documentId: 'privacy', version: '1.0', contentHash: '3'.repeat(64) },
      ],
    });
    expect(LicenseActivateSchema.safeParse(post?.body).success).toBe(true);
  });

  it('puts license errors under the field and re-reads changed documents', async () => {
    let answer = problem(409, 'LICENSE_INSTANCE_MISMATCH');
    const calls = renderAdmin(
      OWNER,
      <MyPlanScreen />,
      api({ preview: legalPreview({ privacy: true }), activate: () => answer }),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Activar licencia/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Activar licencia' });
    await within(dialog).findByText(/Política de privacidad: ya aceptado/);
    typeInto('Texto de la licencia', 'hola', dialog);
    for (const box of within(dialog).getAllByRole('checkbox')) fireEvent.click(box);
    fireEvent.click(activateButton(dialog));
    expect(
      await within(dialog).findByText(/Pega la licencia completa: empieza con ALQL1/),
    ).toBeTruthy();
    expect(calls.some((c) => c.path === '/subscription/license')).toBe(false);

    typeInto('Texto de la licencia', TOKEN, dialog);
    fireEvent.click(activateButton(dialog));
    expect(await within(dialog).findByText(/es de otra instalación/)).toBeTruthy();
    const sent = calls.find((c) => c.path === '/subscription/license')?.body as {
      acceptances: { documentId: string }[];
    };
    expect(sent.acceptances.map((a) => a.documentId)).toEqual(['terms', 'dpa']);

    answer = problem(409, 'LEGAL_DOCUMENT_CHANGED');
    const previews = calls.filter((c) => c.path === '/legal/preview').length;
    fireEvent.click(activateButton(dialog));
    expect(await within(dialog).findByText(/Un documento cambió mientras lo leías/)).toBeTruthy();
    await waitFor(() =>
      expect(calls.filter((c) => c.path === '/legal/preview').length).toBeGreaterThan(previews),
    );
    for (const box of within(dialog).getAllByRole('checkbox')) {
      expect((box as HTMLInputElement).checked).toBe(false);
    }
  });

  it('accepts pending documents without a new license', async () => {
    const pending = subscriptionStatus({ legalPending: true, legalDeadline: '2026-12-06' });
    const calls = renderAdmin(
      OWNER,
      <MyPlanScreen />,
      api({ status: pending, preview: legalPreview({ terms: true, privacy: true }) }),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Revisar y aceptar/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Aceptar documentos' });
    fireEvent.click(await within(dialog).findByRole('checkbox'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Aceptar documentos' }));
    expect(await screen.findByText('Se guardó la aceptación de los documentos.')).toBeTruthy();
    const post = calls.find((c) => c.path === '/legal/acceptances' && c.method === 'POST');
    expect(post?.body).toEqual({
      acceptances: [{ documentId: 'dpa', version: '1.0', contentHash: '2'.repeat(64) }],
    });
  });

  it('marks the full plan and explains what is blocked', async () => {
    renderAdmin(
      OWNER,
      <MyPlanScreen />,
      api({ status: subscriptionStatus({ studentsUsed: 80, nearLimit: true, atLimit: true }) }),
    );
    expect(await screen.findByText(/Llegaste al límite: no se pueden registrar/)).toBeTruthy();
  });
});

/** F29 · free trial: the Básico limit (B24) and the deletion of unpaid trials (decision 53). */
describe('MyPlanScreen in the free trial (F29)', () => {
  const trial = (over: Partial<SubscriptionStatusDto> = {}) =>
    subscriptionStatus({
      state: 'TRIAL',
      plan: null,
      paidUntil: null,
      daysLeft: 3,
      accessUntil: '2026-11-25',
      studentsUsed: 12,
      ...over,
    });

  it('says the trial limit, what happens at the end and offers every plan', async () => {
    renderAdmin(OWNER, <MyPlanScreen />, api({ status: trial() }));
    expect(await screen.findByRole('heading', { name: 'Prueba gratis' })).toBeTruthy();
    expect(screen.getByText('Prueba gratis: hasta 80 alumnos')).toBeTruthy();
    expect(screen.getByText('12 de 80 alumnos')).toBeTruthy();
    expect(screen.getByRole('meter', { name: 'Alumnos usados de la prueba' })).toBeTruthy();
    // F33: the real power-off and deletion dates of the trial (B29).
    expect(screen.getByTestId('trial-timeline').textContent).toMatch(
      /^Si no activas una licencia: el \d{2}\/\d{2}\/\d{4} el sistema se apaga .* se borran todos los datos\.$/,
    );
    const standard = screen.getByRole('listitem', { name: 'Plan Estándar' });
    expect(within(standard).getByText(/Contratar Estándar por WhatsApp/)).toBeTruthy();
  });

  it('a full trial points to Estándar or Ilimitado', async () => {
    renderAdmin(
      OWNER,
      <MyPlanScreen />,
      api({ status: trial({ studentsUsed: 80, nearLimit: true, atLimit: true }) }),
    );
    expect(await screen.findByText(/Llegaste al límite de la prueba gratis/)).toBeTruthy();
    expect(screen.getByText(/activar el plan Estándar o Ilimitado/)).toBeTruthy();
  });
});

describe('MyPlanScreen layout (F36)', () => {
  const license = (n: number) => ({
    id: `l${n}`,
    licenseId: `l${n}`,
    plan: 'BASIC' as const,
    studentLimit: 80,
    period: 'MONTHLY' as const,
    startsAt: `2026-0${n}-01`,
    paidUntil: n === 5 ? '2099-12-31' : `2026-0${n}-28`,
    graceDays: 7,
    issuedAt: `2026-0${n}-01T15:00:00.000Z`,
    activatedAt: `2026-0${n}-01T15:00:00.000Z`,
    activatedBy: null,
  });
  const acceptance = (
    id: string,
    documentId: LegalAcceptanceDto['documentId'],
    title: string,
    version: string,
    acceptedAt: string,
  ): LegalAcceptanceDto => ({
    id,
    documentId,
    title,
    version,
    contentHash: 'a'.repeat(64),
    acceptedAt,
    acceptedBy: { id: 'u1', firstName: 'Ana', lastName: 'Pérez' },
    customerDocument: 'DNI ****5678',
  });

  it('puts the licenses above the plans: the last 3, then "Ver todas (n)"', async () => {
    fakeDetail = { licenses: [5, 4, 3, 2, 1].map(license) };
    renderAdmin(OWNER, <MyPlanScreen />, api());
    const heading = await screen.findByRole('heading', { name: 'Licencias activadas' });
    const plans = screen.getByRole('heading', { name: 'Planes' });
    expect(heading.compareDocumentPosition(plans) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByTestId('license-badge')).toHaveLength(3);
    const more = screen.getByRole('button', { name: 'Ver todas (5)' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(more);
    expect(screen.getAllByTestId('license-badge')).toHaveLength(5);
    const less = screen.getByRole('button', { name: 'Ver solo las últimas' });
    expect(less.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getAllByTestId('license-badge')[0]?.textContent).toBe('Vigente');
  });

  it('does not offer "Ver todas" with 3 licenses or fewer', async () => {
    fakeDetail = { licenses: [3, 2, 1].map(license) };
    renderAdmin(OWNER, <MyPlanScreen />, api());
    expect(await screen.findAllByTestId('license-badge')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /Ver todas/ })).toBeNull();
  });

  it('summarizes the billing data and shows the rest on demand', async () => {
    renderAdmin(OWNER, <MyPlanScreen />, api());
    expect(await screen.findByText('Rosa Quispe Huamán')).toBeTruthy();
    expect(screen.getByText('DNI 12345678')).toBeTruthy();
    expect(screen.getByText('rosa@example.com')).toBeTruthy();
    const address = screen.getByText('Jr. Lima 123, El Tambo, Huancayo, Junín');
    expect(address.closest('dl')?.hidden).toBe(true);
    const toggle = screen.getByRole('button', { name: 'Ver todos los datos' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(address.closest('dl')?.hidden).toBe(false);
    expect(screen.getByRole('button', { name: 'Ver menos' }).getAttribute('aria-expanded')).toBe(
      'true',
    );
  });

  it('groups the accepted documents by type with the version in force and its history', async () => {
    const acceptances = [
      acceptance('t2', 'terms', 'Términos y condiciones', '1.1', '2026-12-01T15:00:00.000Z'),
      acceptance('d1', 'dpa', 'Acuerdo de tratamiento de datos', '1.0', '2026-11-01T15:00:00.000Z'),
      acceptance('t1', 'terms', 'Términos y condiciones', '1.0', '2026-11-01T15:00:00.000Z'),
    ];
    renderAdmin(OWNER, <MyPlanScreen />, api({ acceptances }));
    const groups = await screen.findAllByTestId('legal-group');
    expect(groups).toHaveLength(2);
    const terms = screen.getByRole('listitem', { name: 'Términos y condiciones' });
    expect(within(terms).getByText('Versión 1.1 vigente')).toBeTruthy();
    expect(within(terms).getByText('Historial (1)')).toBeTruthy();
    const current = within(terms).getByRole('link', {
      name: 'Ver copia de Términos y condiciones, versión 1.1',
    });
    expect(current.getAttribute('href')).toContain('/legal/acceptances/t2/document');
    const old = within(terms).getByRole('link', { name: /versión 1\.0, aceptado el/ });
    expect(old.getAttribute('href')).toContain('/legal/acceptances/t1/document');
    const dpa = screen.getByRole('listitem', { name: 'Acuerdo de tratamiento de datos' });
    expect(within(dpa).queryByText(/Historial/)).toBeNull();
  });

  it('says "aceptada" instead of "vigente" while a newer version waits', async () => {
    const status = subscriptionStatus({ legalPending: true, legalDeadline: '2026-12-19' });
    const acceptances = [
      acceptance('t1', 'terms', 'Términos y condiciones', '1.0', '2026-11-01T15:00:00.000Z'),
    ];
    renderAdmin(OWNER, <MyPlanScreen />, api({ status, acceptances }));
    const terms = await screen.findByRole('listitem', { name: 'Términos y condiciones' });
    expect(within(terms).getByText('Versión 1.0 aceptada')).toBeTruthy();
    expect(within(terms).queryByText(/vigente/)).toBeNull();
  });
});
