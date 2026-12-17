import type { AuditActionName } from '@alq/shared';
import { formatDateTime } from '@/lib/format';

type Tone = 'neutral' | 'warning' | 'danger' | 'success' | 'muted';

export const ACTION_LABELS: Record<AuditActionName, string> = {
  CREATE: 'Creación',
  UPDATE: 'Modificación',
  DELETE: 'Eliminación',
  RESTORE: 'Restauración',
  LOGIN: 'Ingreso',
  LOGIN_FAILED: 'Ingreso fallido',
  LOGOUT: 'Salida',
  PASSWORD_RESET: 'Contraseña restablecida',
  QR_ROTATED: 'QR renovado',
  ATTENDANCE_OVERRIDE: 'Corrección de asistencia',
  PAYMENT_VOIDED: 'Pago anulado',
  EXPORT: 'Exportación',
  OFFLINE_SYNC: 'Sincronización sin conexión',
  DEVICE_REVOKED: 'Dispositivo bloqueado',
  CHARGE_WAIVED: 'Cuota exonerada',
  CLASS_CANCELLED: 'Clase cancelada',
  CHARGE_PLAN_SET: 'Pago a cuenta acordado',
  UNIFORM_DELIVERED: 'Uniforme entregado',
  LEAVE_REGISTERED: 'Descanso registrado',
  DEBT_REMINDER_SENT: 'Correo de deuda enviado',
  IMPORT: 'Carga masiva',
  ANONYMIZE: 'Anonimización',
  WHATSAPP_REMINDER: 'Recordatorio por WhatsApp',
};

export const ACTION_TONES: Record<AuditActionName, Tone> = {
  CREATE: 'success',
  UPDATE: 'neutral',
  DELETE: 'danger',
  RESTORE: 'success',
  LOGIN: 'muted',
  LOGIN_FAILED: 'warning',
  LOGOUT: 'muted',
  PASSWORD_RESET: 'warning',
  QR_ROTATED: 'neutral',
  ATTENDANCE_OVERRIDE: 'warning',
  PAYMENT_VOIDED: 'danger',
  EXPORT: 'neutral',
  OFFLINE_SYNC: 'neutral',
  DEVICE_REVOKED: 'danger',
  CHARGE_WAIVED: 'warning',
  CLASS_CANCELLED: 'warning',
  CHARGE_PLAN_SET: 'neutral',
  UNIFORM_DELIVERED: 'success',
  LEAVE_REGISTERED: 'neutral',
  DEBT_REMINDER_SENT: 'neutral',
  IMPORT: 'neutral',
  ANONYMIZE: 'neutral',
  WHATSAPP_REMINDER: 'neutral',
};

/** Entities the API audits today (snake_case, `AuditEntry.entity`), in filter order. */
export const ENTITY_LABELS: Record<string, string> = {
  student: 'Alumno',
  guardian: 'Apoderado',
  group: 'Grupo',
  group_schedule: 'Horario',
  enrollment: 'Matrícula',
  fee_plan: 'Plan',
  attendance: 'Asistencia',
  charge: 'Cuota',
  payment: 'Pago',
  class_cancellation: 'Clase cancelada',
  site: 'Local',
  user: 'Usuario',
  session: 'Sesión',
  device: 'Dispositivo',
  email_outbox: 'Correo',
  report: 'Reporte',
  import_batch: 'Carga masiva',
  whatsapp_settings: 'Plantilla de WhatsApp',
  academy: 'Academia',
};

/** Spanish name of an entity; unknown ones are shown as written, with spaces. */
export function entityLabel(entity: string): string {
  return ENTITY_LABELS[entity] ?? entity.replaceAll('_', ' ');
}

/** Actor shown in a row: the user's name, else who it was (system task or deleted user). */
export function actorLabel(item: {
  actorId: string | null;
  actor: { firstName: string; lastName: string } | null;
}): string {
  if (item.actor) return `${item.actor.firstName} ${item.actor.lastName}`.trim();
  return item.actorId ? 'Usuario eliminado' : 'Sistema';
}

const FIELD_LABELS: Record<string, string> = {
  firstName: 'Nombres',
  lastName: 'Apellidos',
  documentType: 'Tipo de documento',
  documentNumber: 'N.º de documento',
  birthDate: 'Fecha de nacimiento',
  enrolledAt: 'Fecha de inscripción',
  email: 'Correo',
  phone: 'Celular',
  address: 'Dirección',
  status: 'Estado',
  role: 'Rol',
  name: 'Nombre',
  code: 'Código',
  siteId: 'Local',
  siteIds: 'Locales',
  groupId: 'Grupo',
  studentId: 'Alumno',
  guardianId: 'Apoderado',
  amount: 'Monto',
  method: 'Método',
  reason: 'Motivo',
  notes: 'Notas',
  date: 'Fecha',
  from: 'Desde',
  to: 'Hasta',
  format: 'Formato',
  filters: 'Filtros',
  report: 'Reporte',
  rows: 'Filas',
  locked: 'Bloqueado',
  deletedAt: 'Eliminado el',
  createdAt: 'Creado el',
  updatedAt: 'Actualizado el',
};

/** "documentNumber" → "N.º de documento"; unknown keys "someKey" → "some key". */
export function fieldLabel(key: string): string {
  return key
    .split('.')
    .map((part) => FIELD_LABELS[part] ?? part.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())
    .join(' › ');
}

const MAX_TEXT = 200;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function clip(text: string): string {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
}

/** A snapshot value as plain text (rendered as React text, never HTML). */
export function formatAuditValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    if (DATE_TIME.test(value) && !Number.isNaN(Date.parse(value))) return formatDateTime(value);
    return clip(value);
  }
  if (Array.isArray(value) && value.every((v) => typeof v !== 'object' || v === null)) {
    return clip(value.length === 0 ? '—' : value.map((v) => formatAuditValue(v)).join(', '));
  }
  return clip(JSON.stringify(value) ?? '');
}
