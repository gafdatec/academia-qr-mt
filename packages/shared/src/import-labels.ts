import type { BillingModeName } from './fee-plans.js';
import type { WeekdayName } from './groups.js';
import type { ImportIssueCode } from './imports.js';
import type { DocumentTypeName, GuardianRelationshipName } from './people.js';

/**
 * B15 · values of the template's drop-down lists (Spanish, as the client sees them). Matching is
 * done on `importKey` (no accents, lowercase, single spaces), so "MADRE" or "Mama" variants with
 * accents still match; anything else is INVALID_OPTION.
 */
export function importKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[*()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function table<T extends string>(entries: Array<[string, T]>): ReadonlyMap<string, T> {
  return new Map(entries.map(([label, value]) => [importKey(label), value]));
}

export const IMPORT_DOCUMENT_TYPES = table<DocumentTypeName>([
  ['DNI', 'DNI'],
  ['CE', 'CE'],
  ['Carné de extranjería', 'CE'],
  ['Pasaporte', 'PASSPORT'],
  ['Otro', 'OTHER'],
]);

export const IMPORT_RELATIONSHIPS = table<GuardianRelationshipName>([
  ['Padre', 'FATHER'],
  ['Madre', 'MOTHER'],
  ['Apoderado legal', 'LEGAL_GUARDIAN'],
  ['Apoderado', 'LEGAL_GUARDIAN'],
  ['Abuelo(a)', 'GRANDPARENT'],
  ['Abuelo', 'GRANDPARENT'],
  ['Abuela', 'GRANDPARENT'],
  ['Hermano(a)', 'SIBLING'],
  ['Hermano', 'SIBLING'],
  ['Hermana', 'SIBLING'],
  ['Otro', 'OTHER'],
]);

export const IMPORT_YES_NO = table<'yes' | 'no'>([
  ['Sí', 'yes'],
  ['Si', 'yes'],
  ['No', 'no'],
]);

export const IMPORT_BILLING_MODES = table<BillingModeName>([
  ['Cada 30 días desde la inscripción', 'ENROLLMENT_CYCLE'],
  ['Mensual desde la inscripción', 'ENROLLMENT_CYCLE'],
  ['Mes calendario', 'CALENDAR_MONTH'],
]);

export const IMPORT_WEEKDAYS = table<WeekdayName>([
  ['Lunes', 'MONDAY'],
  ['Lun', 'MONDAY'],
  ['Martes', 'TUESDAY'],
  ['Mar', 'TUESDAY'],
  ['Miércoles', 'WEDNESDAY'],
  ['Mié', 'WEDNESDAY'],
  ['Jueves', 'THURSDAY'],
  ['Jue', 'THURSDAY'],
  ['Viernes', 'FRIDAY'],
  ['Vie', 'FRIDAY'],
  ['Sábado', 'SATURDAY'],
  ['Sáb', 'SATURDAY'],
  ['Domingo', 'SUNDAY'],
  ['Dom', 'SUNDAY'],
]);

/** Spanish text of each issue (web preview and the downloadable list of problems). */
export const IMPORT_ISSUE_MESSAGES: Readonly<Record<ImportIssueCode, string>> = {
  REQUIRED: 'Dato obligatorio vacío.',
  INVALID_TEXT: 'Texto demasiado corto, largo o con caracteres no permitidos.',
  INVALID_DOCUMENT: 'Documento inválido (DNI = 8 dígitos).',
  INVALID_DATE: 'Fecha inválida (use dd/mm/aaaa).',
  INVALID_TIME: 'Hora inválida (use 16:00, formato 24 h).',
  INVALID_NUMBER: 'Número inválido.',
  INVALID_MONEY: 'Monto inválido (solo el número, máximo 2 decimales).',
  INVALID_OPTION: 'Valor que no está en la lista desplegable.',
  INVALID_EMAIL: 'Correo inválido.',
  INVALID_PHONE: 'Celular inválido (solo dígitos).',
  DUPLICATE_IN_FILE: 'Repetido en el archivo (mismo documento o nombre).',
  SITE_NOT_FOUND:
    'El local no existe en el sistema (créelo antes) o hay dos con ese nombre (use su código).',
  SITE_NOT_ACTIVE: 'El local está inactivo.',
  SCHEDULE_DURATION: 'La clase debe durar entre 15 minutos y 6 horas.',
  SCHEDULE_OVERLAP: 'Horario que se cruza con otro del mismo grupo.',
  SCHEDULE_LIMIT: 'Más de 14 horarios para el mismo grupo.',
  BIRTH_YEARS_ORDER: 'El año "desde" es mayor que el año "hasta".',
  GROUP_EXISTS: 'El grupo ya existe en el sistema: se usa tal cual (no se cambian sus horarios).',
  GROUP_NAME_TAKEN: 'Ya hubo un grupo con ese nombre en el local (eliminado): use otro nombre.',
  GROUP_NOT_ACTIVE: 'El grupo existe pero está inactivo.',
  PLAN_DUE_DAY: 'Mes calendario necesita día de vencimiento (1 a 28); los otros planes no.',
  PLAN_EXISTS: 'El plan ya existe en el sistema: se usa tal cual.',
  PLAN_NOT_ACTIVE: 'El plan existe pero está archivado.',
  GUARDIAN_EXISTS: 'El apoderado ya está registrado: se vincula sin cambiar sus datos.',
  GUARDIAN_DELETED: 'Hay un apoderado eliminado con este documento: restáurelo antes.',
  CONSENT_PENDING:
    'Sin autorización de datos: se carga como pendiente (sin cuenta de acceso hasta registrarla).',
  GUARDIAN_WITHOUT_CHILDREN: 'No se carga: ninguno de sus hijos se pudo cargar.',
  ADDRESS_IGNORED: 'Dirección demasiado corta: se deja vacía.',
  STUDENT_EXISTS: 'El alumno ya está registrado: se omite (no se cambia).',
  STUDENT_DELETED: 'Hay un alumno eliminado con este documento: restáurelo antes.',
  BIRTH_AFTER_ENROLLMENT: 'La fecha de nacimiento debe ser anterior a la inscripción.',
  ENROLLMENT_DATE_RANGE:
    'Fecha fuera de rango (inscripción desde el 2000 y hasta 60 días adelante).',
  GROUP_NOT_FOUND: 'El grupo no existe en ese local (ni en la hoja Grupos ni en el sistema).',
  GROUP_INVALID: 'El grupo tiene errores en la hoja Grupos.',
  GROUP_FULL: 'El grupo no tiene cupo para este alumno.',
  OUT_OF_CATEGORY: 'El año de nacimiento está fuera de la categoría del grupo (se carga igual).',
  PLAN_NOT_FOUND: 'El plan no existe en ese local (ni en la hoja Planes ni en el sistema).',
  PLAN_INVALID: 'El plan tiene errores en la hoja Planes.',
  DISCOUNT_INCOMPLETE: 'El descuento necesita plan de cuota y motivo.',
  DISCOUNT_TOO_HIGH: 'El descuento es mayor que el monto del plan.',
  NEXT_PAYMENT_PAST:
    'La fecha del próximo pago ya pasó: ponga la próxima fecha y lo que debe en "Deuda pendiente hoy".',
  NEXT_PAYMENT_TOO_FAR: 'La fecha del próximo pago está a más de un año.',
  NEXT_PAYMENT_ASSUMED:
    'Sin fecha del próximo pago: se toma el siguiente vencimiento mensual desde la inscripción.',
  NO_PLAN: 'Sin plan de cuota: no se le generarán mensualidades.',
  GUARDIAN_NOT_FOUND: 'El apoderado no está en la hoja Apoderados ni en el sistema.',
  GUARDIAN_INVALID: 'El apoderado tiene errores en la hoja Apoderados.',
  SAME_GUARDIAN_TWICE: 'El segundo apoderado es la misma persona que el principal.',
};
