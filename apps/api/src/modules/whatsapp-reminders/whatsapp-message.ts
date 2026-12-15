import { centsToMoney, WHATSAPP_DETAIL_MAX, type WhatsappValues } from '@alq/shared';

/** One overdue charge as the message lists it. */
export interface MessageCharge {
  description: string;
  /** ISO date of the oldest money still owed on the charge. */
  dueDate: string;
  overdueCents: number;
}

export interface MessageInput {
  academyName: string;
  guardianFirstName: string;
  studentFirstName: string;
  studentLastName: string;
  siteName: string;
  sitePhone: string | null;
  paymentMethods: string;
  /** Oldest first (the query orders them). */
  charges: readonly MessageCharge[];
}

/** `2026-12-05` → `05/12/2026` (how Peru writes dates). */
export function peruDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

const soles = (cents: number) => `S/ ${centsToMoney(cents)}`;

/**
 * B37 · values of the template placeholders. Pure: unit-tested. Only the first
 * {@link WHATSAPP_DETAIL_MAX} charges are listed one by one (a WhatsApp message should stay
 * short); the total always counts every charge.
 */
export function messageValues(input: MessageInput): WhatsappValues {
  const total = input.charges.reduce((sum, c) => sum + c.overdueCents, 0);
  const shown = input.charges
    .slice(0, WHATSAPP_DETAIL_MAX)
    .map((c) => `• ${c.description}: ${soles(c.overdueCents)} (venció el ${peruDate(c.dueDate)})`);
  const rest = input.charges.length - shown.length;
  if (rest > 0) shown.push(`• y ${rest} ${rest === 1 ? 'cuota más' : 'cuotas más'}`);
  const oldest = input.charges.reduce<string | null>(
    (min, c) => (min === null || c.dueDate < min ? c.dueDate : min),
    null,
  );
  return {
    apoderado: input.guardianFirstName,
    alumno: `${input.studentFirstName} ${input.studentLastName}`,
    monto: soles(total),
    vencimiento: oldest ? peruDate(oldest) : '',
    detalle: shown.join('\n'),
    academia: input.academyName,
    local: input.siteName,
    telefono_local: input.sitePhone ?? '',
    medios_pago: input.paymentMethods,
  };
}
