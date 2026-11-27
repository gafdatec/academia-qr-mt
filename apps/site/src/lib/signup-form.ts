import {
  type CustomerType,
  type LicensePeriod,
  type SignupInput,
  SignupInputSchema,
  type SignupStartMode,
  SUBSCRIPTION_PLANS,
  type SubscriptionPlan,
} from '@alq/shared';

/**
 * F32 · state of the signup form of the site (`/registro`) and its mapping to the B28 schema.
 * Pure functions, so the rules are tested without a browser; the screen only renders them.
 */
export interface SignupFormState {
  startMode: SignupStartMode;
  plan: SubscriptionPlan;
  period: '' | LicensePeriod;
  customerType: '' | CustomerType;
  legalName: string;
  documentType: 'DNI' | 'CE';
  documentNumber: string;
  ruc: string;
  address: string;
  email: string;
  phone: string;
  repName: string;
  repDocType: 'DNI' | 'CE';
  repDocNumber: string;
  academyName: string;
  shortName: string;
  initials: string;
  subtitle: string;
  primaryColor: string;
  province: string;
  hasLogo: '' | 'yes' | 'no';
  logoAuthorized: boolean;
  replyToEmail: string;
  adminName: string;
  adminEmail: string;
  preferredSubdomain: string;
  familiesInformed: boolean;
  under14Consent: boolean;
  willAcceptTerms: boolean;
  signupPrivacy: boolean;
}
export type FieldKey = keyof SignupFormState;

export const EMPTY_FORM: SignupFormState = {
  startMode: 'TRIAL',
  plan: 'STANDARD',
  period: '',
  customerType: '',
  legalName: '',
  documentType: 'DNI',
  documentNumber: '',
  ruc: '',
  address: '',
  email: '',
  phone: '',
  repName: '',
  repDocType: 'DNI',
  repDocNumber: '',
  academyName: '',
  shortName: '',
  initials: '',
  subtitle: '',
  primaryColor: '#0066FD',
  province: '',
  hasLogo: '',
  logoAuthorized: false,
  replyToEmail: '',
  adminName: '',
  adminEmail: '',
  preferredSubdomain: '',
  familiesInformed: false,
  under14Consent: false,
  willAcceptTerms: false,
  signupPrivacy: false,
};

export const DRAFT_KEY = 'acadexy-registro-v1';

const opt = (v: string) => (v.trim() === '' ? undefined : v.trim());

/** Object sent to `/api/registro` (without the Turnstile token and the honeypot). */
export function toPayload(s: SignupFormState, submissionId: string) {
  const person = s.customerType === 'PERSON';
  const company = s.customerType === 'COMPANY';
  return {
    submissionId,
    startMode: s.startMode,
    plan: s.plan,
    period: s.startMode === 'PAID' ? s.period || undefined : undefined,
    profile: {
      customerType: s.customerType || undefined,
      legalName: s.legalName,
      documentType: person ? s.documentType : 'RUC',
      documentNumber: person ? s.documentNumber : s.ruc,
      address: s.address,
      representativeName: company ? s.repName : undefined,
      representativeDocumentType: company ? s.repDocType : undefined,
      representativeDocumentNumber: company ? s.repDocNumber : undefined,
      email: s.email,
      phone: s.phone,
    },
    brand: {
      academyName: s.academyName,
      shortName: s.shortName,
      initials: s.initials,
      subtitle: opt(s.subtitle),
      primaryColor: s.primaryColor,
      province: s.province,
      hasLogo: s.hasLogo === '' ? undefined : s.hasLogo === 'yes',
      logoAuthorized: s.hasLogo === 'yes' ? s.logoAuthorized : undefined,
    },
    access: {
      replyToEmail: s.replyToEmail,
      adminName: s.adminName,
      adminEmail: s.adminEmail,
      preferredSubdomain: opt(s.preferredSubdomain),
    },
    consents: {
      familiesInformed: s.familiesInformed,
      under14Consent: s.under14Consent,
      willAcceptTerms: s.willAcceptTerms,
      signupPrivacy: s.signupPrivacy,
    },
  };
}

/** Schema path → form field, for the error under each field. */
export function fieldOf(path: string, s: SignupFormState): FieldKey | null {
  const [group, key = ''] = path.split('.');
  if (group === 'period' || group === 'plan' || group === 'startMode') return group;
  if (group === 'profile') {
    const map: Record<string, FieldKey> = {
      customerType: 'customerType',
      legalName: 'legalName',
      documentType: s.customerType === 'PERSON' ? 'documentType' : 'ruc',
      documentNumber: s.customerType === 'PERSON' ? 'documentNumber' : 'ruc',
      address: 'address',
      email: 'email',
      phone: 'phone',
      representativeName: 'repName',
      representativeDocumentType: 'repDocType',
      representativeDocumentNumber: 'repDocNumber',
    };
    return map[key] ?? null;
  }
  if (group === 'brand' || group === 'access' || group === 'consents') {
    return key in EMPTY_FORM ? (key as FieldKey) : null;
  }
  return null;
}

export const MESSAGES: Partial<Record<FieldKey, string>> = {
  period: 'Elige si pagarás mensual o anual.',
  customerType: 'Elige el tipo de cliente.',
  legalName: 'Escribe el nombre completo o la razón social.',
  documentNumber: 'Revisa el número: el DNI tiene 8 dígitos y el carné de extranjería de 9 a 12.',
  ruc: 'Revisa el RUC: 11 dígitos (10… para persona con RUC, 20… para empresa).',
  address: 'Escribe la dirección completa con distrito, provincia y departamento.',
  email: 'Escribe un correo válido.',
  phone: 'Escribe un celular de contacto.',
  repName: 'Escribe el nombre del representante legal.',
  repDocNumber: 'Revisa el documento del representante.',
  academyName: 'Escribe el nombre de la academia (al menos 3 letras).',
  shortName: 'Escribe un nombre corto (2 a 24 letras).',
  initials: 'De 1 a 3 letras.',
  subtitle: 'Máximo 60 caracteres en una línea.',
  primaryColor: 'Usa un color como #0066FD.',
  province: 'Escribe la provincia principal.',
  hasLogo: 'Dinos si tienen logo.',
  logoAuthorized: 'Marca la autorización para usar el logo.',
  replyToEmail: 'Escribe un correo válido.',
  adminName: 'Escribe el nombre completo del administrador.',
  adminEmail: 'Escribe un correo válido.',
  preferredSubdomain: 'De 3 a 30 letras minúsculas, números o guiones; algunas están reservadas.',
  familiesInformed: 'Es necesario para registrar alumnos.',
  under14Consent: 'Es necesario para registrar alumnos.',
  willAcceptTerms: 'Es necesario para activar el sistema.',
  signupPrivacy: 'Debes leer y aceptar el aviso de privacidad del registro.',
};

export type FieldErrors = Partial<Record<FieldKey, string>>;

export function validate(
  s: SignupFormState,
  submissionId: string,
): { data: SignupInput; errors: FieldErrors } | { data: null; errors: FieldErrors } {
  const result = SignupInputSchema.safeParse(toPayload(s, submissionId));
  if (result.success) return { data: result.data, errors: {} };
  return {
    data: null,
    errors: errorsFromPaths(
      result.error.issues.map((i) => i.path.join('.')),
      s,
    ),
  };
}

/** Also used with the `fields` of a 400 answer of the function. */
export function errorsFromPaths(paths: readonly string[], s: SignupFormState): FieldErrors {
  const errors: FieldErrors = {};
  for (const path of paths) {
    const key = fieldOf(path, s);
    if (key && !errors[key]) errors[key] = MESSAGES[key] ?? 'Revisa este dato.';
  }
  return errors;
}

/** Required fields for the progress bar, given the current answers. */
export function requiredFields(s: SignupFormState): FieldKey[] {
  const keys: FieldKey[] = ['customerType', 'legalName', 'address', 'email', 'phone'];
  if (s.startMode === 'PAID') keys.push('period');
  // F32 fix 1: the DNI check character is not asked.
  if (s.customerType === 'PERSON') keys.push('documentNumber');
  else if (s.customerType) keys.push('ruc');
  if (s.customerType === 'COMPANY') keys.push('repName', 'repDocNumber');
  keys.push('academyName', 'shortName', 'initials', 'primaryColor', 'province', 'hasLogo');
  if (s.hasLogo === 'yes') keys.push('logoAuthorized');
  keys.push('replyToEmail', 'adminName', 'adminEmail');
  keys.push('familiesInformed', 'under14Consent', 'willAcceptTerms', 'signupPrivacy');
  return keys;
}

export function progress(s: SignupFormState): { done: number; total: number } {
  const keys = requiredFields(s);
  const done = keys.filter((k) => {
    const v = s[k];
    return typeof v === 'boolean' ? v : String(v).trim() !== '';
  }).length;
  return { done, total: keys.length };
}

/** Plan from `?plan=` of the pricing buttons (`basic`, `standard`, `multisite`). */
export function planFromQuery(raw: string | null): SubscriptionPlan | null {
  const up = (raw ?? '').toUpperCase();
  return (SUBSCRIPTION_PLANS as readonly string[]).includes(up) ? (up as SubscriptionPlan) : null;
}

/**
 * F32 fix 2 (audit F32-A M1): the draft lives at most 7 days in this browser and never keeps
 * document numbers (DNI, CE, RUC), which are typed again after a reload.
 */
export const DRAFT_TTL_DAYS = 7;
export const DRAFT_SKIPPED: readonly FieldKey[] = ['documentNumber', 'ruc', 'repDocNumber'];
const DAY_MS = 86_400_000;

export function writeDraft(s: SignupFormState, now = Date.now()): string {
  const data: Record<string, unknown> = { savedAt: now };
  for (const key of Object.keys(EMPTY_FORM) as FieldKey[]) {
    if (!DRAFT_SKIPPED.includes(key)) data[key] = s[key];
  }
  return JSON.stringify(data);
}

/** Saved draft → state; expired drafts, unknown keys and wrong types are ignored. */
export function readDraft(raw: string | null, now = Date.now()): SignupFormState {
  const state = { ...EMPTY_FORM };
  if (!raw) return state;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const savedAt = typeof data.savedAt === 'number' ? data.savedAt : 0;
    if (now - savedAt > DRAFT_TTL_DAYS * DAY_MS || savedAt > now) return state;
    for (const key of Object.keys(EMPTY_FORM) as FieldKey[]) {
      if (DRAFT_SKIPPED.includes(key)) continue;
      const v = data[key];
      if (typeof v === typeof EMPTY_FORM[key]) (state as Record<string, unknown>)[key] = v;
    }
  } catch {
    // a broken draft starts a clean form
  }
  if (!planFromQuery(state.plan)) state.plan = EMPTY_FORM.plan;
  if (state.startMode !== 'TRIAL' && state.startMode !== 'PAID') state.startMode = 'TRIAL';
  return state;
}
