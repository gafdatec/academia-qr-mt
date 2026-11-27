import { describe, expect, it } from 'vitest';
import { dniCheckCharacters } from './academy-profile.js';
import {
  buildSignupDocument,
  RESERVED_SUBDOMAINS,
  SIGNUP_PRIVACY_VERSION,
  SIGNUP_SCHEMA_VERSION,
  SignupInputSchema,
  signupFileName,
  signupSummary,
  slugifyAcademy,
} from './signup.js';

const DNI = '12345678';
const check = dniCheckCharacters(DNI)?.digit ?? '';

function validSignup(over: Record<string, unknown> = {}) {
  return {
    submissionId: '0b5e9a3c-1c9e-4f8a-9d3e-6a7b8c9d0e1f',
    startMode: 'TRIAL',
    plan: 'STANDARD',
    profile: {
      customerType: 'PERSON',
      legalName: 'Rosa Quispe Mamani',
      documentType: 'DNI',
      documentNumber: DNI,
      documentCheck: check,
      address: 'Av. Huancavelica 123, El Tambo, Huancayo, Junín',
      email: 'rosa@example.com',
      phone: '916 501 927',
    },
    brand: {
      academyName: 'Academia Deportiva Los Andes',
      shortName: 'Los Andes',
      initials: 'la',
      primaryColor: '#c8102e',
      province: 'Junín',
      hasLogo: true,
      logoAuthorized: true,
    },
    access: {
      replyToEmail: 'Academia@Gmail.com',
      adminName: 'Rosa Quispe',
      adminEmail: 'rosa@example.com',
      preferredSubdomain: 'losandes',
    },
    consents: {
      familiesInformed: true,
      under14Consent: true,
      willAcceptTerms: true,
      signupPrivacy: true,
    },
    ...over,
  };
}

const paths = (input: unknown) => {
  const r = SignupInputSchema.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
};

describe('SignupInputSchema (B28)', () => {
  it('accepts a trial signup and normalizes case and color', () => {
    const s = SignupInputSchema.parse(validSignup());
    expect(s.brand.initials).toBe('LA');
    expect(s.brand.primaryColor).toBe('#C8102E');
    expect(s.access.replyToEmail).toBe('academia@gmail.com');
  });

  it('requires the billing period only to hire now', () => {
    expect(paths(validSignup({ startMode: 'PAID' }))).toEqual(['period']);
    expect(paths(validSignup({ startMode: 'PAID', period: 'ANNUAL' }))).toEqual([]);
  });

  it('reuses the "Mi plan" legal profile rules (DNI check, company representative, RUC)', () => {
    const bad = validSignup();
    (bad.profile as Record<string, unknown>).documentCheck = check === '0' ? '1' : '0';
    expect(paths(bad)).toContain('profile.documentCheck');
    const company = validSignup({
      profile: {
        customerType: 'COMPANY',
        legalName: 'Club Los Andes S.A.C.',
        documentType: 'RUC',
        documentNumber: '20612538086',
        address: 'Av. Huancavelica 123, El Tambo, Huancayo',
        email: 'club@example.com',
        phone: '916501927',
      },
    });
    expect(paths(company)).toContain('profile.representativeName');
  });

  it('needs the logo authorization when a logo is sent', () => {
    const s = validSignup();
    (s.brand as Record<string, unknown>).logoAuthorized = false;
    expect(paths(s)).toEqual(['brand.logoAuthorized']);
  });

  it('rejects reserved and malformed subdomains', () => {
    for (const sub of RESERVED_SUBDOMAINS) {
      const s = validSignup();
      (s.access as Record<string, unknown>).preferredSubdomain = sub;
      expect(paths(s)).toContain('access.preferredSubdomain');
    }
    const s = validSignup();
    (s.access as Record<string, unknown>).preferredSubdomain = '-mal-';
    expect(paths(s)).toContain('access.preferredSubdomain');
  });

  it('rejects control characters (mail header injection) and unknown keys', () => {
    const s = validSignup();
    (s.brand as Record<string, unknown>).academyName = 'Los Andes\r\nBcc: x@example.com';
    expect(paths(s)).toContain('brand.academyName');
    expect(paths({ ...validSignup(), website: 'spam' })).toEqual(['']);
  });

  it('every consent must be true', () => {
    const s = validSignup();
    (s.consents as Record<string, unknown>).under14Consent = false;
    expect(paths(s)).toContain('consents.under14Consent');
  });
});

describe('signup document and file name', () => {
  it('stamps version, source, time and privacy version; the trial has no period', () => {
    const input = SignupInputSchema.parse(validSignup({ period: 'MONTHLY' }));
    const doc = buildSignupDocument(input, new Date('2026-11-27T15:00:00Z'));
    expect(doc.schemaVersion).toBe(SIGNUP_SCHEMA_VERSION);
    expect(doc.source).toBe('acadexy.app/registro');
    expect(doc.submittedAt).toBe('2026-11-27T15:00:00.000Z');
    expect(doc.privacyVersion).toBe(SIGNUP_PRIVACY_VERSION);
    expect(JSON.parse(JSON.stringify(doc)).period).toBeUndefined();
  });

  it('slugs the academy name for the attachment', () => {
    expect(slugifyAcademy('Academia Ñandú F.C.')).toBe('academia-nandu-f-c');
    expect(slugifyAcademy('  ¡¡¡  ')).toBe('academia');
    expect(slugifyAcademy('a'.repeat(80))).toHaveLength(60);
    expect(signupFileName('Los Andes')).toBe('los-andes.json');
  });

  it('summary in Spanish with the plan name and the academy', () => {
    const text = signupSummary(SignupInputSchema.parse(validSignup()));
    expect(text).toContain('Plan: Estándar');
    expect(text).toContain('Inicio: Prueba gratis');
    expect(text).toContain('Academia: Academia Deportiva Los Andes');
    expect(text).not.toContain('Pago:');
  });
});
