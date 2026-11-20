import {
  type DebtReminderBulkResultDto,
  type DebtReminderPreviewDto,
  type DebtReminderResultDto,
  moneyToCents,
} from '@alq/shared';
import { formatMoney } from '@/lib/format';

/**
 * F16 · texts of the debt reminders by email (B13 `billing.remind`: the three admin roles).
 * Pure: unit-tested. At most one email per student and day goes to the primary guardian.
 */

/** Overdue money as the API sends it (`"0.00"` = nothing overdue). */
export function hasOverdue(amount: string | null | undefined): boolean {
  if (!amount) return false;
  try {
    return moneyToCents(amount) > 0;
  } catch {
    return false;
  }
}

export function reminderDoneMessage(result: DebtReminderResultDto, studentName: string): string {
  return result.outcome === 'ALREADY_SENT'
    ? `Hoy ya se envió un aviso de deuda a la familia de ${studentName}. Se envía como máximo uno por día.`
    : `Se envió el aviso de deuda de ${studentName} (${formatMoney(result.overdueAmount)} vencido) al apoderado principal.`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Lines of the bulk confirmation (what will happen if the admin confirms). */
export function previewLines(preview: DebtReminderPreviewDto): string[] {
  const lines = [
    `${plural(preview.overdueStudents, 'alumno tiene', 'alumnos tienen')} pagos vencidos.`,
  ];
  if (preview.alreadySentToday > 0) {
    lines.push(
      `${plural(preview.alreadySentToday, 'ya recibió', 'ya recibieron')} el aviso hoy (no se repite).`,
    );
  }
  if (preview.withoutRecipient > 0) {
    lines.push(
      `${plural(preview.withoutRecipient, 'alumno no tiene', 'alumnos no tienen')} un apoderado con correo que reciba avisos.`,
    );
  }
  lines.push(
    preview.toSend === 0
      ? 'No hay correos nuevos para enviar.'
      : `Se enviarán ${plural(preview.toSend, 'correo', 'correos')}, uno por alumno, al apoderado principal.`,
  );
  return lines;
}

/**
 * Where the emails really go: `log` = nothing leaves the server (development),
 * `mailtrap-sandbox` = Mailtrap's test inbox, never the families. Only `mailtrap` is real.
 */
export function testModeNotice(preview: DebtReminderPreviewDto): string | null {
  if (preview.provider === 'mailtrap') return null;
  return preview.provider === 'mailtrap-sandbox'
    ? 'Modo de prueba: los correos llegan a la bandeja de prueba de Mailtrap, no a las familias.'
    : 'Modo de prueba: los correos quedan registrados pero todavía no salen del servidor.';
}

export function bulkDoneMessage(result: DebtReminderBulkResultDto): string {
  const parts = [
    result.queued === 0
      ? 'No se enviaron correos nuevos.'
      : `Se enviaron ${plural(result.queued, 'aviso', 'avisos')} de deuda.`,
  ];
  if (result.alreadySent > 0) parts.push(`${result.alreadySent} ya lo habían recibido hoy.`);
  if (result.withoutRecipient > 0) {
    parts.push(`${result.withoutRecipient} sin apoderado con correo.`);
  }
  return parts.join(' ');
}
