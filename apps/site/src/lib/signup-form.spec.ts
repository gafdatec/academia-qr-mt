import { SignupInputSchema } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import {
  EMPTY_FORM,
  errorsFromPaths,
  planFromQuery,
  progress,
  readDraft,
  type SignupFormState,
  toPayload,
  validate,
  writeDraft,
} from './signup-form';

const ID = '0b5e9a3c-1c9e-4f8a-9d3e-6a7b8c9d0e1f';

function filled(over: Partial<SignupFormState> = {}): SignupFormState {
  return {
    ...EMPTY_FORM,
    customerType: 'PERSON',
    legalName: 'Rosa Quispe Mamani',
    documentNumber: '12345678',
    address: 'Av. Huancavelica 123, El Tambo, Huancayo',
    email: 'rosa@example.com',
    phone: '916501927',
    academyName: 'Academia Los Andes',
    shortName: 'Los Andes',
    initials: 'LA',
    province: 'Junín',
    hasLogo: 'no',
    replyToEmail: 'academia@gmail.com',
    adminName: 'Rosa Quispe',
    adminEmail: 'rosa@example.com',
    familiesInformed: true,
    under14Consent: true,
    willAcceptTerms: true,
    signupPrivacy: true,
    ...over,
  };
}

describe('signup form (F32)', () => {
  it('a filled trial form is valid against the B28 schema', () => {
    const r = validate(filled(), ID);
    expect(r.errors).toEqual({});
    expect(r.data?.profile.documentType).toBe('DNI');
    expect(r.data?.profile.documentCheck).toBeUndefined();
    expect(r.data?.period).toBeUndefined();
  });

  it('an empty form marks every required field in Spanish', () => {
    const { errors } = validate(EMPTY_FORM, ID);
    expect(errors.customerType).toBe('Elige el tipo de cliente.');
    expect(errors.academyName).toBeDefined();
    expect(errors.hasLogo).toBe('Dinos si tienen logo.');
    expect(errors.signupPrivacy).toContain('aviso de privacidad');
    expect(errors.period).toBeUndefined();
  });

  it('hiring now asks for the billing period', () => {
    expect(validate(filled({ startMode: 'PAID' }), ID).errors).toEqual({
      period: 'Elige si pagarás mensual o anual.',
    });
    expect(validate(filled({ startMode: 'PAID', period: 'ANNUAL' }), ID).errors).toEqual({});
  });

  it('RUC customers send the RUC as the document; a company needs its representative', () => {
    const company = filled({
      customerType: 'COMPANY',
      legalName: 'Club Los Andes S.A.C.',
      ruc: '20612538086',
    });
    const payload = toPayload(company, ID);
    expect(payload.profile.documentType).toBe('RUC');
    expect(payload.profile.documentNumber).toBe('20612538086');
    expect(Object.keys(validate(company, ID).errors)).toEqual(
      expect.arrayContaining(['repName', 'repDocNumber']),
    );
    const bad = validate(filled({ customerType: 'PERSON_WITH_RUC', ruc: '12345678901' }), ID);
    expect(bad.errors.ruc).toContain('RUC');
  });

  it('a logo needs the authorization; the payload passes the schema shape', () => {
    expect(validate(filled({ hasLogo: 'yes' }), ID).errors).toEqual({
      logoAuthorized: 'Marca la autorización para usar el logo.',
    });
    expect(SignupInputSchema.safeParse(toPayload(filled(), ID)).success).toBe(true);
  });

  it('maps the field paths of a 400 answer to the form fields', () => {
    const errs = errorsFromPaths(['profile.documentNumber', 'access.adminEmail'], filled());
    expect(Object.keys(errs)).toEqual(['documentNumber', 'adminEmail']);
  });

  it('progress counts only the fields that apply', () => {
    // The color starts with a default value.
    expect(progress(EMPTY_FORM)).toEqual({ done: 1, total: 18 });
    // F32 fix 1: no DNI check character among the required fields.
    expect(progress({ ...EMPTY_FORM, customerType: 'PERSON' }).total).toBe(19);
    const p = progress(filled());
    expect(p.done).toBe(p.total);
  });

  it('reads ?plan= and a saved draft safely', () => {
    expect(planFromQuery('standard')).toBe('STANDARD');
    expect(planFromQuery('multisite')).toBe('MULTISITE');
    expect(planFromQuery('gold')).toBeNull();
    expect(readDraft('{broken')).toEqual(EMPTY_FORM);
    const now = Date.now();
    const draft = readDraft(
      JSON.stringify({ savedAt: now, legalName: 'Rosa', plan: 'GOLD', hasLogo: 7, x: 1 }),
      now,
    );
    expect(draft.legalName).toBe('Rosa');
    expect(draft.plan).toBe(EMPTY_FORM.plan);
    expect(draft.hasLogo).toBe('');
    expect(draft).not.toHaveProperty('x');
  });

  it('fix 2 (audit F32-A M1): the draft expires after 7 days and never keeps document numbers', () => {
    const now = Date.UTC(2026, 10, 27);
    const raw = writeDraft(
      filled({ documentNumber: '12345678', ruc: '20612538086', repDocNumber: '70000001' }),
      now,
    );
    const saved = JSON.parse(raw) as Record<string, unknown>;
    for (const key of ['documentNumber', 'ruc', 'repDocNumber'])
      expect(saved).not.toHaveProperty(key);
    expect(saved.legalName).toBe('Rosa Quispe Mamani');
    expect(readDraft(raw, now + 6 * 86_400_000).legalName).toBe('Rosa Quispe Mamani');
    expect(readDraft(raw, now + 6 * 86_400_000).documentNumber).toBe('');
    expect(readDraft(raw, now + 8 * 86_400_000)).toEqual(EMPTY_FORM);
    // A draft without a date (older format) is discarded.
    expect(readDraft(JSON.stringify({ legalName: 'Rosa' }), now)).toEqual(EMPTY_FORM);
  });
});
