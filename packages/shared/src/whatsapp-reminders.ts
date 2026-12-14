import { z } from 'zod';
import type { Page } from './auth.js';
import { PageQuerySchema } from './auth.js';
import { cleanText } from './text.js';

/**
 * B37 (decision 75, module M4 phase 1) · debt reminders by WhatsApp with a `wa.me` link: no API,
 * no cost. The API composes the message from the academy template with the real figures; the
 * admin's phone opens WhatsApp with it already written and the admin presses "Enviar". The
 * system only knows the link was opened: each opening is counted per charge and audited.
 * Same roles as the email reminder (`billing.remind`); the template is the SYSTEM_ADMIN's
 * (`academy.write`).
 */

/** Country code added to a 9-digit Peruvian mobile (9xxxxxxxx). */
export const WHATSAPP_DEFAULT_COUNTRY = '51';
export const WHATSAPP_TEMPLATE_MAX = 1000;
export const WHATSAPP_PAYMENT_METHODS_MAX = 300;
/** Charges listed one by one in `{detalle}`; the rest become "y N más". */
export const WHATSAPP_DETAIL_MAX = 8;
export const DEBTORS_PAGE_MAX = 100;

/** Placeholders of the template, in the order the editor shows them. */
export const WHATSAPP_PLACEHOLDERS = [
  'apoderado',
  'alumno',
  'monto',
  'vencimiento',
  'detalle',
  'academia',
  'local',
  'telefono_local',
  'medios_pago',
] as const;
export type WhatsappPlaceholder = (typeof WHATSAPP_PLACEHOLDERS)[number];

export const WHATSAPP_PLACEHOLDER_LABELS: Readonly<Record<WhatsappPlaceholder, string>> = {
  apoderado: 'Nombre del apoderado',
  alumno: 'Nombre y apellido del alumno',
  monto: 'Total vencido (S/ 0.00)',
  vencimiento: 'Fecha del vencimiento más antiguo',
  detalle: 'Lista de cuotas vencidas',
  academia: 'Nombre de la academia',
  local: 'Nombre del local',
  telefono_local: 'Teléfono del local',
  medios_pago: 'Medios de pago',
};

export const DEFAULT_WHATSAPP_TEMPLATE = [
  'Hola {apoderado}, le saludamos de {academia} ({local}).',
  'Le recordamos que {alumno} tiene un pago pendiente de {monto}, vencido desde el {vencimiento}:',
  '{detalle}',
  'Puede pagar por: {medios_pago}',
  'Si ya realizó el pago, por favor ignore este mensaje. ¡Gracias!',
].join('\n');

const PLACEHOLDER_RE = /\{([a-z_]+)\}/g;

/** Placeholders written in a template that the system does not know (empty = valid). */
export function unknownPlaceholders(template: string): string[] {
  const known = new Set<string>(WHATSAPP_PLACEHOLDERS);
  const found = new Set<string>();
  for (const match of template.matchAll(PLACEHOLDER_RE)) {
    const name = match[1] ?? '';
    if (!known.has(name)) found.add(name);
  }
  return [...found];
}

/** Control characters other than the line break (a tab or a bell has no place in a message). */
function hasControlCharacters(value: string): boolean {
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if ((code < 0x20 && code !== 0x0a) || code === 0x7f) return true;
  }
  return false;
}

/** Keeps line breaks (the message has lines); trims each line and drops 3+ blank lines. */
const templateText = z
  .string()
  .transform((v) =>
    v
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
  )
  .pipe(
    z
      .string()
      .min(20)
      .max(WHATSAPP_TEMPLATE_MAX)
      // No control characters other than the line break.
      .refine((v) => !hasControlCharacters(v), {
        message: 'must not contain control characters',
      })
      .refine((v) => unknownPlaceholders(v).length === 0, {
        message: 'has unknown placeholders',
      }),
  );

/** `PUT /whatsapp-reminders/settings` (SYSTEM_ADMIN). */
export const WhatsappSettingsInputSchema = z.object({
  template: templateText,
  /** Free text for `{medios_pago}` (e.g. "Yape 999 999 999 a nombre de …"); empty = none. */
  paymentMethods: z.union([cleanText(3, WHATSAPP_PAYMENT_METHODS_MAX), z.literal('')]),
});
export type WhatsappSettingsInput = z.output<typeof WhatsappSettingsInputSchema>;

export interface WhatsappSettingsDto {
  template: string;
  paymentMethods: string;
  /** true = the academy never saved its own template (the default one applies). */
  isDefault: boolean;
  updatedAt: string | null;
}

/**
 * Digits for `wa.me` (country code + number, no `+`), or null when the phone cannot be a
 * WhatsApp number. A 9-digit number starting with 9 is a Peruvian mobile and gets 51; a number
 * written with `+` or `00` keeps its own country code; anything else is rejected (a Lima
 * landline cannot receive WhatsApp).
 */
export function whatsappPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const international = trimmed.startsWith('+') || trimmed.startsWith('00');
  let digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('00')) digits = digits.slice(2);
  if (!international) {
    if (/^9\d{8}$/.test(digits)) return `${WHATSAPP_DEFAULT_COUNTRY}${digits}`;
    if (/^519\d{8}$/.test(digits)) return digits;
    return null;
  }
  if (digits.startsWith(WHATSAPP_DEFAULT_COUNTRY)) {
    return /^519\d{8}$/.test(digits) ? digits : null;
  }
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

/** "+51 ••• ••• 321": enough to recognize the number without showing it whole. */
export function maskWhatsappPhone(digits: string): string {
  return `+${digits.slice(0, digits.length - 9)} ••• ••• ${digits.slice(-3)}`;
}

export function whatsappUrl(digits: string, text: string): string {
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export type WhatsappValues = Readonly<Record<WhatsappPlaceholder, string>>;

/**
 * Message of a template. Every known placeholder is replaced (empty values leave nothing) and a
 * line left empty only by an empty placeholder is dropped (e.g. no payment methods saved).
 */
export function renderWhatsappMessage(template: string, values: WhatsappValues): string {
  const lines = template.split('\n').flatMap((line) => {
    let onlyEmpty = PLACEHOLDER_RE.test(line);
    PLACEHOLDER_RE.lastIndex = 0;
    const out = line.replace(PLACEHOLDER_RE, (whole, name: string) => {
      const value = (values as Record<string, string | undefined>)[name];
      if (value === undefined) return whole;
      if (value !== '') onlyEmpty = false;
      return value;
    });
    if (onlyEmpty && out.replace(/[^\p{L}\p{N}]/gu, '').length === 0) return [];
    // A line such as "Puede pagar por: " with nothing after the colon says nothing either.
    if (onlyEmpty && /:\s*$/.test(out)) return [];
    return [out];
  });
  return lines.join('\n').trim();
}

export interface WhatsappChargeDto {
  chargeId: string;
  description: string;
  /** Date of the oldest money still owed on this charge (next part of a plan). */
  dueDate: string;
  overdueAmount: string;
  /** Times a WhatsApp reminder was opened for this charge (all time). */
  reminderCount: number;
}

export interface WhatsappGuardianOptionDto {
  guardianId: string;
  fullName: string;
  isPrimary: boolean;
  /** Masked number, or null when the phone cannot receive WhatsApp. */
  phoneMasked: string | null;
}

/** `GET /students/:id/whatsapp-reminder?guardianId=` (nothing is written). */
export interface WhatsappReminderPreviewDto {
  studentId: string;
  studentName: string;
  overdueAmount: string;
  charges: WhatsappChargeDto[];
  guardians: WhatsappGuardianOptionDto[];
  /** Guardian the message is for (the primary one unless another was asked); null = none. */
  guardianId: string | null;
  message: string;
  /** `https://wa.me/...` link, null when the chosen guardian has no WhatsApp number. */
  url: string | null;
}

export const WhatsappPreviewQuerySchema = z.object({ guardianId: z.uuid().optional() });
export type WhatsappPreviewQuery = z.output<typeof WhatsappPreviewQuerySchema>;

/** `POST /students/:id/whatsapp-reminder`: the admin opened the link (counted once per clientRef). */
export const WhatsappReminderRecordSchema = z.object({
  guardianId: z.uuid(),
  /** UUID v7 made by the web when the dialog opens: retries never count twice. */
  clientRef: z.uuid({ version: 'v7' }),
});
export type WhatsappReminderRecordInput = z.output<typeof WhatsappReminderRecordSchema>;

export interface WhatsappReminderResultDto {
  studentId: string;
  outcome: 'RECORDED' | 'DUPLICATE';
  /** Charges counted by this reminder. */
  charges: number;
}

/** `GET /debtors`: students with overdue money in the request scope, largest debt first. */
export const DebtorListQuerySchema = PageQuerySchema.extend({
  pageSize: z.coerce.number().int().min(1).max(DEBTORS_PAGE_MAX).default(25),
});
export type DebtorListQuery = z.output<typeof DebtorListQuerySchema>;

export interface DebtorDto {
  studentId: string;
  firstName: string;
  lastName: string;
  siteId: string;
  overdueAmount: string;
  overdueCharges: number;
  oldestDueDate: string;
  /** Primary guardian (or oldest link) that receives notices; null = none. */
  guardianName: string | null;
  /** false = no guardian, or the guardian's phone cannot receive WhatsApp. */
  hasWhatsapp: boolean;
  /** WhatsApp reminders opened for the overdue charges (sum of their counters). */
  reminderCount: number;
  lastReminderAt: string | null;
}

export interface DebtorPageDto extends Page<DebtorDto> {
  /** Sum of the overdue money of every debtor in scope (not only this page). */
  totalOverdue: string;
}
