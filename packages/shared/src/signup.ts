import { z } from 'zod';
import { AcademyProfileInputSchema } from './academy-profile.js';
import { LICENSE_PERIODS, SUBSCRIPTION_PLANS } from './license.js';
import { PRODUCT } from './product.js';
import { planEntry } from './subscription.js';

/**
 * B28 (decision 60) · signup of a new academy from the Acadexy site (`/registro`). The site
 * validates with this schema, the Pages Function (`functions/api/registro.ts`) validates again
 * and mails the document as `<slug>.json` to Gafda's inbox. The document is versioned so the
 * future "Panel Acadexy" can import it: `profile` is exactly the "Mi plan" legal profile
 * (`AcademyProfileInputSchema`), so it can be loaded into an installation as is.
 */
export const SIGNUP_SCHEMA_VERSION = 'acadexy.signup/1';
/** Version of the privacy notice of the signup (`/legal/registro` of the site). */
export const SIGNUP_PRIVACY_VERSION = 'registro-1.1';
export const SIGNUP_SOURCE = `${PRODUCT.domain}/registro`;
/** Max request body accepted by the function (a real signup is ~2 KB). */
export const SIGNUP_MAX_BYTES = 16 * 1024;

export const SIGNUP_START_MODES = ['TRIAL', 'PAID'] as const;
export type SignupStartMode = (typeof SIGNUP_START_MODES)[number];

/**
 * Subdomains of acadexy.app that are never given to an academy (decision 51). F41: the same list
 * as the CHECK `academies_slug_reserved_chk` (a test compares them).
 */
export const RESERVED_SUBDOMAINS = [
  'www',
  'demo',
  'notificaciones',
  'api',
  'app',
  'admin',
  'mail',
  'panel',
  'registro',
  'soporte',
  'ayuda',
  'status',
  'static',
  'cdn',
  'smtp',
  'ftp',
  'blog',
  'docs',
] as const;

/** One line of text: trimmed, no control characters (they would break mail headers). */
const line = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    // biome-ignore lint/suspicious/noControlCharactersInRegex: the point is to reject them
    .regex(/^[^\u0000-\u001f\u007f]*$/, { message: 'must be a single line of text' });

const email = z.string().trim().toLowerCase().pipe(z.email().max(160));

export const SignupBrandSchema = z
  .object({
    academyName: line(3, 80),
    shortName: line(2, 24),
    initials: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-ZÁÉÍÓÚÑÜ]{1,3}$/, { message: 'must be 1 to 3 letters' }),
    subtitle: line(0, 60).optional(),
    primaryColor: z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/, { message: 'must be a hex color like #1A2B3C' })
      .transform((v) => v.toUpperCase()),
    province: line(2, 80),
    hasLogo: z.boolean(),
    /** Required (true) when the academy sends a logo: it owns it and lets Gafda use it. */
    logoAuthorized: z.boolean().optional(),
  })
  .strict()
  .refine((b) => !b.hasLogo || b.logoAuthorized === true, {
    path: ['logoAuthorized'],
    message: 'the academy must authorize the use of its logo',
  });

export const SignupAccessSchema = z
  .object({
    /** Where the families' replies go (`MAIL_REPLY_TO`, B21). */
    replyToEmail: email,
    adminName: line(5, 120),
    adminEmail: email,
    preferredSubdomain: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9](?:[a-z0-9-]{1,28})[a-z0-9]$/, {
        message: '3 to 30 lowercase letters, digits or dashes',
      })
      // F41: the same rule as the subdomain of a pool (`xn--…` names included).
      .refine((v) => !v.includes('--'), { message: 'no double dashes' })
      .refine((v) => !(RESERVED_SUBDOMAINS as readonly string[]).includes(v), {
        message: 'is reserved',
      })
      .optional(),
  })
  .strict();

export const SignupConsentsSchema = z
  .object({
    familiesInformed: z.literal(true),
    under14Consent: z.literal(true),
    willAcceptTerms: z.literal(true),
    signupPrivacy: z.literal(true),
  })
  .strict();

export const SignupInputSchema = z
  .object({
    /** Client UUID, reused on retries (idempotency of the mail). */
    submissionId: z.uuid(),
    startMode: z.enum(SIGNUP_START_MODES),
    /** Plan the academy wants (the trial always runs with the Básico limit, B24). */
    plan: z.enum(SUBSCRIPTION_PLANS),
    /** Required to hire now; ignored for the trial. */
    period: z.enum(LICENSE_PERIODS).optional(),
    profile: AcademyProfileInputSchema,
    brand: SignupBrandSchema,
    access: SignupAccessSchema,
    consents: SignupConsentsSchema,
  })
  .strict()
  .refine((s) => s.startMode === 'TRIAL' || s.period !== undefined, {
    path: ['period'],
    message: 'is required to hire a plan',
  });
export type SignupInput = z.output<typeof SignupInputSchema>;

/** What the function mails (the JSON attachment). */
export interface SignupDocument extends SignupInput {
  schemaVersion: typeof SIGNUP_SCHEMA_VERSION;
  source: string;
  submittedAt: string;
  privacyVersion: string;
}

export function buildSignupDocument(input: SignupInput, now: Date): SignupDocument {
  return {
    schemaVersion: SIGNUP_SCHEMA_VERSION,
    source: SIGNUP_SOURCE,
    submittedAt: now.toISOString(),
    privacyVersion: SIGNUP_PRIVACY_VERSION,
    ...input,
    // The trial has no billing period.
    period: input.startMode === 'TRIAL' ? undefined : input.period,
  };
}

/** "Academia Ñandú F.C." → "academia-nandu-f-c" (file name of the attachment). */
export function slugifyAcademy(name: string): string {
  const slug = name
    .normalize('NFD')
    .replaceAll(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return slug || 'academia';
}

export function signupFileName(academyName: string): string {
  return `${slugifyAcademy(academyName)}.json`;
}

const CUSTOMER_LABEL = {
  PERSON: 'Persona natural',
  PERSON_WITH_RUC: 'Persona natural con RUC',
  COMPANY: 'Empresa',
} as const;

/** Readable Spanish summary (mail body, "Copiar resumen" and WhatsApp on the site). */
export function signupSummary(s: SignupInput): string {
  const p = s.profile;
  const doc = `${p.documentType} ${p.documentNumber}${p.documentCheck ? `-${p.documentCheck}` : ''}`;
  const rows: [string, string | undefined][] = [
    ['Inicio', s.startMode === 'TRIAL' ? 'Prueba gratis' : 'Contratar ya'],
    ['Plan', planEntry(s.plan).name],
    ['Pago', s.period === 'ANNUAL' ? 'Anual' : s.period === 'MONTHLY' ? 'Mensual' : undefined],
    ['Tipo de cliente', CUSTOMER_LABEL[p.customerType]],
    ['Nombre o razón social', p.legalName],
    ['Documento', doc],
    ['Representante legal', p.representativeName],
    [
      'Documento del representante',
      p.representativeDocumentNumber
        ? `${p.representativeDocumentType} ${p.representativeDocumentNumber}${
            p.representativeDocumentCheck ? `-${p.representativeDocumentCheck}` : ''
          }`
        : undefined,
    ],
    ['Domicilio fiscal', p.address],
    ['Correo', p.email],
    ['Celular', p.phone],
    ['Academia', s.brand.academyName],
    ['Nombre corto', s.brand.shortName],
    ['Iniciales', s.brand.initials],
    ['Subtítulo', s.brand.subtitle || undefined],
    ['Color', s.brand.primaryColor],
    ['Provincia', s.brand.province],
    [
      'Logo',
      s.brand.hasLogo ? 'Sí, lo envía por WhatsApp (uso autorizado)' : 'No, nombre en texto',
    ],
    ['Correo para respuestas', s.access.replyToEmail],
    ['Administrador', `${s.access.adminName} <${s.access.adminEmail}>`],
    ['Dirección web preferida', s.access.preferredSubdomain],
  ];
  return [
    `REGISTRO EN ${PRODUCT.name.toUpperCase()}`,
    '',
    ...rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`),
    '',
    'Declara: familias informadas, consentimiento de padres de menores de 14, aceptará los términos al activar la licencia y leyó el aviso de privacidad del registro.',
  ].join('\n');
}
