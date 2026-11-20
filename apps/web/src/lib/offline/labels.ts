import type { QueuedCommand } from './db';

/** Why the server did not apply a command (conflicts tray, Spanish). */
const CODE_LABELS: Record<string, string> = {
  ALREADY_RECORDED: 'Ya estaba registrado.',
  ATTENDANCE_ALREADY_RECORDED: 'Ya estaba registrado.',
  QR_REVOKED: 'El QR fue reemplazado antes de la lectura.',
  STUDENT_NOT_ACTIVE: 'El alumno está suspendido o retirado.',
  NO_CLASS_NOW: 'No tenía clase a esa hora.',
  NOT_ENROLLED: 'No estaba matriculado en ese grupo ese día.',
  GROUP_NOT_ACTIVE: 'El grupo ya no está activo.',
  // B13
  STUDENT_NOT_ENROLLED: 'El alumno no tenía una matrícula vigente en este local.',
  ENROLLMENT_PAUSED: 'La matrícula del alumno estaba en pausa.',
  STUDENT_ON_LEAVE: 'El alumno estaba en descanso ese día.',
  QR_INVALID: 'El QR no es válido.',
  NOT_FOUND: 'El alumno no es de este local.',
  CLIENT_REF_CONFLICT: 'Lectura repetida con datos distintos.',
  OFFLINE_CAPTURE_TOO_OLD: 'La lectura tiene más de 72 horas: ya no se puede registrar.',
  OFFLINE_CAPTURE_IN_FUTURE: 'La hora del celular estaba adelantada.',
  VALIDATION_FAILED: 'Los datos guardados no son válidos.',
  MAKEUP_CREDIT_UNAVAILABLE: 'El crédito de recuperación ya no está disponible.',
  READ_ONLY_ROLE: 'Tu rol no puede registrar cobros.',
};

export function resultReason(command: Pick<QueuedCommand, 'result'>): string {
  const code = command.result?.code;
  if (!code) return 'Sin detalle del servidor.';
  return CODE_LABELS[code] ?? 'El servidor no lo aceptó.';
}

export const COMMAND_TYPE_LABELS: Record<QueuedCommand['type'], string> = {
  ATTENDANCE_SCAN: 'Lectura QR',
  ATTENDANCE_MANUAL: 'Registro manual',
  PAYMENT: 'Cobro',
};

/** "15 enviadas, 1 en conflicto" (sync summary for the tray and the scanner). */
export function summaryText(summary: {
  applied: number;
  duplicate: number;
  conflict: number;
  rejected: number;
}): string {
  const parts: string[] = [];
  const sent = summary.applied + summary.duplicate;
  if (sent > 0) parts.push(`${sent} ${sent === 1 ? 'enviada' : 'enviadas'}`);
  if (summary.conflict > 0) parts.push(`${summary.conflict} en conflicto`);
  if (summary.rejected > 0) {
    parts.push(`${summary.rejected} ${summary.rejected === 1 ? 'rechazada' : 'rechazadas'}`);
  }
  return parts.length > 0 ? parts.join(', ') : 'Nada que enviar';
}
