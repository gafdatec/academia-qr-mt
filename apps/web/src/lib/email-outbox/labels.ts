import type { EmailStatusName, EmailTemplateName } from '@alq/shared';

export const EMAIL_OUTBOX_HREF = '/admin/correos';

export const TEMPLATE_LABELS: Record<EmailTemplateName, string> = {
  ATTENDANCE_CONFIRMATION: 'Asistencia',
  PAYMENT_REMINDER: 'Cuota por vencer',
  PAYMENT_OVERDUE: 'Cuota vencida',
  PAYMENT_RECEIPT: 'Recibo de pago',
  PASSWORD_RESET: 'Restablecer contraseña',
  ACCOUNT_WELCOME: 'Bienvenida',
  CLASS_CANCELLED: 'Clase cancelada',
  // B17: required by the exhaustive Record (the "Mi plan" screens are F22)
  LEGAL_ACCEPTANCE: 'Aceptación de documentos legales',
  // B18: new version of the privacy policy, one per guardian
  LEGAL_PRIVACY_UPDATE: 'Política de privacidad actualizada',
  RETENTION_NOTICE: 'Datos por anonimizar',
};

export const STATUS_LABELS: Record<EmailStatusName, string> = {
  PENDING: 'Pendiente',
  PROCESSING: 'Enviando',
  SENT: 'Enviado',
  FAILED: 'Fallido',
  CANCELLED: 'Cancelado',
};

export const STATUS_TONES: Record<
  EmailStatusName,
  'neutral' | 'warning' | 'danger' | 'success' | 'muted'
> = {
  PENDING: 'warning',
  PROCESSING: 'neutral',
  SENT: 'success',
  FAILED: 'danger',
  CANCELLED: 'muted',
};

/** `MAIL_PROVIDER` of the API, in words. */
export function providerLabel(provider: string): string {
  if (provider === 'resend') return 'Resend';
  if (provider === 'log') return 'Registro local (no se envían correos reales)';
  return provider;
}

/** `last_error` of the outbox (B11 `safeReason`: codes, never addresses) in Spanish. */
export function lastErrorLabel(error: string): string {
  if (error.startsWith('TEMPLATE_DISABLED')) return 'Plantilla desactivada';
  if (error.startsWith('QUOTA_EXCEEDED')) return 'Se agotaron los correos del mes de tu plan';
  if (error.startsWith('SEND_INTERRUPTED')) return 'Envío interrumpido';
  return error;
}
