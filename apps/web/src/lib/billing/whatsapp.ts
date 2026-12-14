import {
  type DebtorDto,
  unknownPlaceholders,
  WHATSAPP_PAYMENT_METHODS_MAX,
  WHATSAPP_TEMPLATE_MAX,
  type WhatsappReminderResultDto,
} from '@alq/shared';
import { z } from 'zod';
import { formatRelative } from '@/lib/format';

/**
 * F39 · texts of the WhatsApp reminders (B37, `wa.me`). Pure: unit-tested. The system only
 * knows the admin opened WhatsApp with the message: the admin still presses "Enviar" there,
 * so the texts never say "enviado".
 */

/** "Recordado 1 vez" / "Recordado 3 veces"; null when never reminded. */
export function reminderCountLabel(count: number): string | null {
  if (count <= 0) return null;
  return `Recordado ${count} ${count === 1 ? 'vez' : 'veces'} por WhatsApp`;
}

/** Short badge for a charge row. */
export function reminderBadge(count: number): string | null {
  return count > 0 ? `WhatsApp ×${count}` : null;
}

/** Second line of a debtor: who gets the message and when they were last reminded. */
export function debtorReminderLine(debtor: DebtorDto, now: Date = new Date()): string {
  const parts: string[] = [];
  parts.push(
    debtor.guardianName
      ? `Apoderado: ${debtor.guardianName}${debtor.hasWhatsapp ? '' : ' (sin WhatsApp)'}`
      : 'Sin apoderado que reciba avisos',
  );
  const count = reminderCountLabel(debtor.reminderCount);
  if (count) {
    parts.push(
      debtor.lastReminderAt
        ? `${count}, el último ${formatRelative(debtor.lastReminderAt, now)}`
        : count,
    );
  }
  return parts.join(' · ');
}

/** Why the WhatsApp button of a debtor is off (null = it can be used). */
export function debtorWhatsappBlocker(debtor: DebtorDto): string | null {
  if (!debtor.guardianName) return 'El alumno no tiene un apoderado que reciba avisos.';
  if (!debtor.hasWhatsapp) return 'El celular del apoderado no puede recibir WhatsApp.';
  return null;
}

export function whatsappDoneMessage(
  result: WhatsappReminderResultDto,
  studentName: string,
): string {
  return result.outcome === 'DUPLICATE'
    ? `Ya se había registrado este recordatorio de ${studentName}.`
    : `Se abrió WhatsApp con el recordatorio de ${studentName}. Revisa en WhatsApp que el mensaje haya salido.`;
}

/**
 * Template form (B37 `WhatsappSettingsInputSchema`): the same rules with Spanish messages. The
 * API normalizes the text again (line trimming, blank lines).
 */
export const whatsappTemplateFormSchema = z.object({
  template: z
    .string()
    .trim()
    .min(20, { message: 'Escribe un mensaje de al menos 20 caracteres.' })
    .max(WHATSAPP_TEMPLATE_MAX, {
      message: `El mensaje admite hasta ${WHATSAPP_TEMPLATE_MAX} caracteres.`,
    })
    .superRefine((value, ctx) => {
      const unknown = unknownPlaceholders(value);
      if (unknown.length > 0) {
        ctx.addIssue({
          code: 'custom',
          message: `No existe ${unknown.map((u) => `{${u}}`).join(', ')}. Usa solo los datos de la lista.`,
        });
      }
    }),
  paymentMethods: z
    .string()
    .trim()
    .max(WHATSAPP_PAYMENT_METHODS_MAX, {
      message: `Los medios de pago admiten hasta ${WHATSAPP_PAYMENT_METHODS_MAX} caracteres.`,
    })
    .refine((v) => v.length === 0 || v.length >= 3, {
      message: 'Escribe al menos 3 caracteres o deja el campo vacío.',
    }),
});
export type WhatsappTemplateForm = z.input<typeof whatsappTemplateFormSchema>;

/** Inserts `{placeholder}` at the caret (or at the end), returning the text and the new caret. */
export function insertPlaceholder(
  text: string,
  placeholder: string,
  start: number | null,
  end: number | null,
): { text: string; caret: number } {
  const token = `{${placeholder}}`;
  const from = start ?? text.length;
  const to = end ?? from;
  return { text: text.slice(0, from) + token + text.slice(to), caret: from + token.length };
}
