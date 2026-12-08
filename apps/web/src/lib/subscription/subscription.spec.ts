import {
  AcademyProfileInputSchema,
  BRAND,
  type LicenseHistoryItemDto,
  PLAN_CATALOG,
  type SubscriptionStatusDto,
} from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { ApiError, errorMessage } from '@/lib/api/errors';
import { subscriptionStatus } from '@/test/subscription-fixtures';
import {
  type AcademyProfileForm,
  academyProfileFormSchema,
  academyProfileFormValues,
  newAcademyProfileForm,
  toAcademyProfilePayload,
} from './academy-profile-form';
import {
  expiryText,
  subscriptionNotice,
  TRIAL_END_TEXT,
  trialDeletionText,
  trialLimitText,
  trialTimelineText,
  usage,
} from './labels';
import { licenseBadge, planMove, planPrice, upgradeMessage, withIgv } from './upgrade';

const status = (over: Partial<SubscriptionStatusDto>) => subscriptionStatus(over);

describe('subscriptionNotice (F22 banner)', () => {
  it('says nothing while active and far from the limit', () => {
    expect(subscriptionNotice(status({}), 'SYSTEM_ADMIN')).toBeNull();
  });

  it('warns every staff role in grace, with the suspension date', () => {
    const grace = status({
      state: 'GRACE',
      paidUntil: '2026-11-20',
      accessUntil: '2026-11-27',
      daysLeft: -2,
    });
    const owner = subscriptionNotice(grace, 'SYSTEM_ADMIN');
    expect(owner).toMatchObject({ tone: 'danger', action: 'Ir a Mi plan' });
    expect(owner?.text).toContain('28/11/2026');
    const site = subscriptionNotice(grace, 'SITE_ADMIN');
    expect(site?.text).toContain('avisa al administrador del sistema');
    expect(site?.action).toBeNull();
  });

  it('shows the trial, renewal, legal and 90 % notices only to the system admin', () => {
    const trial = status({
      state: 'TRIAL',
      plan: null,
      paidUntil: null,
      daysLeft: 3,
      accessUntil: '2026-11-25',
    });
    expect(subscriptionNotice(trial, 'SYSTEM_ADMIN')?.text).toBe(
      'Prueba gratis: quedan 3 días. Activa una licencia antes del 26/11/2026. Ese día el sistema se apaga y nadie podrá ingresar, tampoco las familias.',
    );
    expect(subscriptionNotice(trial, 'SYSTEM_ADMIN')?.tone).toBe('warning');
    const early = { ...trial, daysLeft: 5 };
    expect(subscriptionNotice(early, 'SYSTEM_ADMIN')).toMatchObject({
      tone: 'info',
      text: 'Prueba gratis: quedan 5 días. Activa una licencia antes del 26/11/2026.',
    });
    expect(subscriptionNotice(trial, 'SITE_ADMIN')).toBeNull();
    expect(subscriptionNotice(trial, 'GENERAL_ADMIN')).toBeNull();
    expect(subscriptionNotice(status({ daysLeft: 1 }), 'SYSTEM_ADMIN')?.text).toBe(
      'Tu suscripción vence en 1 día.',
    );
    const legal = status({ legalPending: true, legalDeadline: '2026-12-06' });
    expect(subscriptionNotice(legal, 'SYSTEM_ADMIN')?.text).toBe(
      'Hay documentos legales por aceptar antes del 06/12/2026.',
    );
    expect(subscriptionNotice(legal, 'SITE_ADMIN')).toBeNull();
    const near = status({ studentsUsed: 73, nearLimit: true });
    expect(subscriptionNotice(near, 'SYSTEM_ADMIN')?.action).toBe('Mejorar plan');
    expect(subscriptionNotice(near, 'SITE_ADMIN')).toBeNull();
  });

  it('tells whoever can add students that the plan is full; the read-only role is not told', () => {
    const full = status({ studentsUsed: 80, nearLimit: true, atLimit: true });
    expect(subscriptionNotice(full, 'SITE_ADMIN')?.text).toContain('llegó al límite de 80 alumnos');
    expect(subscriptionNotice(full, 'SYSTEM_ADMIN')?.action).toBe('Mejorar plan');
    expect(subscriptionNotice(full, 'GENERAL_ADMIN')).toBeNull();
  });

  it('leaves the suspended case to the full-screen notice', () => {
    expect(
      subscriptionNotice(status({ state: 'SUSPENDED', reason: 'PAYMENT' }), 'SYSTEM_ADMIN'),
    ).toBeNull();
  });
});

describe('expiryText and usage', () => {
  it('describes each state', () => {
    expect(expiryText(status({ paidUntil: '2026-12-31', daysLeft: 39 }))).toBe(
      'Pagado hasta el 31/12/2026.',
    );
    expect(expiryText(status({ paidUntil: '2026-11-24', daysLeft: 2 }))).toBe(
      'Pagado hasta el 24/11/2026 (vence en 2 días).',
    );
    expect(expiryText(status({ state: 'SUSPENDED', reason: 'TRIAL_ENDED' }))).toContain(
      'Terminó la prueba gratis',
    );
  });

  it('caps the bar at 100 % and handles plans without limit', () => {
    expect(usage(status({ studentsUsed: 40 }))).toMatchObject({
      percent: 50,
      text: '40 de 80 alumnos',
    });
    expect(usage(status({ studentsUsed: 90 })).percent).toBe(100);
    expect(usage(status({ studentLimit: null, studentsUsed: 1 }))).toMatchObject({
      percent: null,
      text: '1 alumno · sin límite',
    });
  });
});

const person: AcademyProfileForm = {
  ...newAcademyProfileForm(),
  legalName: 'Rosa Quispe Huamán',
  documentNumber: '12345678',
  address: 'Jr. Lima 123, El Tambo, Huancayo, Junín',
  email: 'rosa@example.com',
  phone: '964 123 456',
};

const errorsOf = (form: AcademyProfileForm) => {
  const result = academyProfileFormSchema.safeParse(form);
  return result.success
    ? {}
    : Object.fromEntries(result.error.issues.map((i) => [i.path[0], i.message]));
};

describe('academy profile form (decisions 37–38)', () => {
  it('accepts a person with DNI without the check character (F32 fix 1); the API agrees', () => {
    const payload = toAcademyProfilePayload(academyProfileFormSchema.parse(person));
    expect(payload).toMatchObject({ documentType: 'DNI', documentNumber: '12345678' });
    expect(payload.documentCheck).toBeUndefined();
    expect(payload.representativeName).toBeUndefined();
    expect(AcademyProfileInputSchema.safeParse(payload).success).toBe(true);
  });

  it('checks the DNI length in Spanish', () => {
    expect(errorsOf({ ...person, documentNumber: '1234' }).documentNumber).toBe(
      'El DNI tiene 8 dígitos.',
    );
  });

  it('sends RUC for people with a business and companies; checks the prefix and módulo 11', () => {
    const ruc10 = {
      ...person,
      customerType: 'PERSON_WITH_RUC' as const,
      documentNumber: '10456789019',
    };
    const payload = toAcademyProfilePayload(academyProfileFormSchema.parse(ruc10));
    expect(payload).toMatchObject({ documentType: 'RUC', documentNumber: '10456789019' });
    expect(payload.documentCheck).toBeUndefined();
    expect(AcademyProfileInputSchema.safeParse(payload).success).toBe(true);
    expect(errorsOf({ ...ruc10, documentNumber: '20100000009' }).documentNumber).toMatch(
      /empieza con 10/,
    );
    expect(errorsOf({ ...ruc10, documentNumber: '10456789010' }).documentNumber).toMatch(
      /no es válido/,
    );
  });

  it('requires the legal representative of a company and sends it only then', () => {
    const company: AcademyProfileForm = {
      ...person,
      customerType: 'COMPANY',
      legalName: 'Deportes Andinos S.A.C.',
      documentNumber: '20100000009',
    };
    const missing = errorsOf(company);
    expect(missing.representativeName).toBeDefined();
    expect(missing.representativeDocumentNumber).toBe('El DNI tiene 8 dígitos.');
    const full = {
      ...company,
      representativeName: 'Luis Quispe Rojas',
      representativeDocumentNumber: '70000001',
    };
    const payload = toAcademyProfilePayload(academyProfileFormSchema.parse(full));
    expect(payload).toMatchObject({
      representativeDocumentType: 'DNI',
      representativeDocumentNumber: '70000001',
    });
    expect(payload.representativeDocumentCheck).toBeUndefined();
    expect(payload.documentCheck).toBeUndefined();
    expect(AcademyProfileInputSchema.safeParse(payload).success).toBe(true);
  });

  it('starts an edit from the saved profile', () => {
    const values = academyProfileFormValues({
      customerType: 'PERSON',
      legalName: 'Rosa Quispe',
      documentType: 'DNI',
      documentNumber: '12345678',
      address: 'Jr. Lima 123, Huancayo',
      representativeName: null,
      representativeDocumentType: null,
      representativeDocumentNumber: null,
      email: 'rosa@example.com',
      phone: '964123456',
      receipt: 'boleta',
      updatedAt: '2026-11-22T15:00:00.000Z',
      updatedBy: null,
    });
    expect(values).toMatchObject({ documentNumber: '12345678' });
    expect(values).not.toHaveProperty('documentCheck');
  });
});

describe('B17 error messages', () => {
  it('explains the plan limit with the numbers of the problem', () => {
    const problem = {
      type: 'urn:alq:problem:PLAN_STUDENT_LIMIT',
      title: 'PLAN_STUDENT_LIMIT',
      status: 409,
      code: 'PLAN_STUDENT_LIMIT' as const,
      limit: 80,
      used: 80,
      adding: 1,
    };
    expect(errorMessage(new ApiError(409, 'PLAN_STUDENT_LIMIT', { problem }))).toBe(
      'Tu plan permite 80 alumnos y ya tienes 80. Para agregar más, mejora el plan en "Mi plan" o retira alumnos que ya no vienen.',
    );
    expect(errorMessage(new ApiError(409, 'PLAN_STUDENT_LIMIT'))).toMatch(/límite de alumnos/);
    expect(errorMessage(new ApiError(402, 'SUBSCRIPTION_SUSPENDED'))).toMatch(/suspendido/);
  });
});

describe('prices with IGV and plan moves (user review)', () => {
  it('adds 18 % in integer cents to a price before IGV; a price with IGV stays as it is', () => {
    // A catalog before IGV (before B36): 79.00 + 18 % = 93.22.
    expect(withIgv('79.00')).toBe('93.22');
    expect(withIgv('1990.00')).toBe('2348.20');
    // B36: the catalog prices already include IGV (regular S/ 89 · 149 · 229).
    expect(PLAN_CATALOG.map((p) => planPrice(p.monthlyPrice, true).total)).toEqual([
      '89.00',
      '149.00',
      '229.00',
    ]);
    expect(planPrice('69.00', true)).toEqual({ total: '69.00', base: '69.00', includesIgv: true });
  });

  it('only offers higher plans; the trial can hire any', () => {
    expect(planMove('STANDARD', 'BASIC')).toBe('upgrade');
    expect(planMove('BASIC', 'STANDARD')).toBe('downgrade');
    expect(planMove('BASIC', 'BASIC')).toBe('current');
    expect(planMove('BASIC', null)).toBe('hire');
    const basic = PLAN_CATALOG[0];
    if (!basic) throw new Error('catalog');
    expect(upgradeMessage(basic, null, 'academia-x', true).replaceAll('\u00a0', ' ')).toBe(
      // B26: the academy brand (BRAND.name), so an academy branch keeps this spec green.
      `Hola, soy de ${BRAND.name} (instalación academia-x). Quiero contratar el plan Básico (hasta 80 alumnos, S/ 89.00 al mes con IGV).`,
    );
  });

  it('colors each license: in force, about to end, grace, expired or replaced', () => {
    const lic = (paidUntil: string): LicenseHistoryItemDto => ({
      id: 'x',
      licenseId: 'x',
      plan: 'BASIC',
      studentLimit: 80,
      period: 'MONTHLY',
      startsAt: '2026-11-01',
      paidUntil,
      graceDays: 7,
      issuedAt: '2026-11-01T15:00:00.000Z',
      activatedAt: '2026-11-01T15:00:00.000Z',
      activatedBy: null,
    });
    const today = '2026-11-22';
    expect(licenseBadge(lic('2026-12-31'), true, status({}), today)).toEqual({
      tone: 'success',
      label: 'Vigente',
    });
    expect(licenseBadge(lic('2026-11-22'), true, status({ daysLeft: 0 }), today).label).toBe(
      'Vence hoy',
    );
    expect(
      licenseBadge(lic('2026-11-20'), true, status({ state: 'GRACE', daysLeft: -2 }), today),
    ).toEqual({
      tone: 'warning',
      label: 'Vencida · en gracia',
    });
    expect(licenseBadge(lic('2026-11-01'), true, status({ state: 'SUSPENDED' }), today).tone).toBe(
      'danger',
    );
    expect(licenseBadge(lic('2026-10-31'), false, status({}), today)).toEqual({
      tone: 'danger',
      label: 'Vencida',
    });
    expect(licenseBadge(lic('2026-12-31'), false, status({}), today)).toEqual({
      tone: 'muted',
      label: 'Reemplazada',
    });
  });
});

/** F29 · free-trial limit (B24) and deletion of unpaid trials (decision 53). */
describe('F29 free trial texts', () => {
  const trial = (over: Partial<SubscriptionStatusDto> = {}) =>
    status({
      state: 'TRIAL',
      plan: null,
      paidUntil: null,
      daysLeft: 3,
      accessUntil: '2026-11-25',
      ...over,
    });

  it('says the trial limit only while there is no plan', () => {
    expect(trialLimitText(trial())).toBe('Prueba gratis: hasta 80 alumnos');
    expect(trialLimitText(status({}))).toBeNull();
    expect(usage(trial({ studentsUsed: 12 })).text).toBe('12 de 80 alumnos');
  });

  it('a full trial points to the bigger plans, also for the site admin', () => {
    const full = trial({ studentsUsed: 80, nearLimit: true, atLimit: true });
    expect(subscriptionNotice(full, 'SYSTEM_ADMIN')).toMatchObject({
      text: 'Llegaste al límite de 80 alumnos de la prueba gratis: no se pueden agregar más.',
      action: 'Ver planes',
    });
    expect(subscriptionNotice(full, 'SITE_ADMIN')?.text).toBe(
      'La academia llegó al límite de 80 alumnos de la prueba gratis: no se pueden agregar más.',
    );
  });

  it('the trial notice adds the students used near the limit', () => {
    expect(
      subscriptionNotice(trial({ studentsUsed: 75, nearLimit: true }), 'SYSTEM_ADMIN')?.text,
    ).toBe(
      'Prueba gratis: quedan 3 días. Activa una licencia antes del 26/11/2026. Ese día el sistema se apaga y nadie podrá ingresar, tampoco las familias. Usas 75 de 80 alumnos de la prueba.',
    );
  });

  it('an unpaid trial shows its deletion date, 15 days after the suspension', () => {
    const ended = status({
      state: 'SUSPENDED',
      reason: 'TRIAL_ENDED',
      plan: null,
      paidUntil: null,
      accessUntil: '2026-11-08',
    });
    expect(trialDeletionText(ended)).toBe(
      'Si no se activa una licencia, la instalación y todos sus datos se borrarán el 24/11/2026.',
    );
    expect(expiryText(ended)).toContain('se borrarán el 24/11/2026');
    expect(trialDeletionText(status({ state: 'SUSPENDED', reason: 'PAYMENT' }))).toBeNull();
    expect(trialDeletionText(trial())).toBeNull();
    expect(TRIAL_END_TEXT).toContain('15 días después');
    expect(TRIAL_END_TEXT).toContain('el sistema se apaga');
  });

  it('F33: the trial shows the power-off and deletion dates (B29)', () => {
    expect(trialTimelineText(trial())).toBe(
      'Si no activas una licencia: el 26/11/2026 el sistema se apaga (ni el personal ni las familias podrán ingresar) y el 11/12/2026 se borran todos los datos.',
    );
    expect(trialTimelineText(status({}))).toBeNull();
    expect(
      trialTimelineText(status({ state: 'SUSPENDED', reason: 'TRIAL_ENDED', plan: null })),
    ).toBeNull();
  });

  it('the 409 of a full trial names the bigger plans', () => {
    const problem = {
      type: 'urn:alq:problem:PLAN_STUDENT_LIMIT',
      title: 'PLAN_STUDENT_LIMIT',
      status: 409,
      code: 'PLAN_STUDENT_LIMIT' as const,
      limit: 80,
      used: 80,
      adding: 1,
      trial: true,
    };
    expect(errorMessage(new ApiError(409, 'PLAN_STUDENT_LIMIT', { problem }))).toBe(
      'La prueba gratis permite 80 alumnos y ya tienes 80. Para agregar más, elige el plan Estándar o Ilimitado en "Mi plan" o retira alumnos que ya no vienen.',
    );
  });
});
