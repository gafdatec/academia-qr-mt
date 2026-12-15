import type { ErrorCode, ProblemDetails, ProblemFieldError } from '@alq/shared';

/** Client-side failures that never come from the API. */
export type ClientErrorCode = 'NETWORK_ERROR' | 'UNEXPECTED_RESPONSE';
export type ApiErrorCode = ErrorCode | ClientErrorCode;

/** Standard members of a problem; anything else is an extension. */
const PROBLEM_MEMBERS = new Set([
  'type',
  'title',
  'status',
  'detail',
  'instance',
  'code',
  'requestId',
  'errors',
]);

/** Error thrown by the api-client for every non-2xx response or network failure. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly fieldErrors: ProblemFieldError[];
  readonly requestId: string | undefined;
  /** Seconds from the `Retry-After` header (429 responses). */
  readonly retryAfterSeconds: number | undefined;
  /**
   * Extra members of the problem (e.g. `student`, `todaySlots` of 409 NO_CLASS_NOW). Untrusted
   * shape: read them only through a parser (`lib/attendance/scan-outcome.ts`).
   */
  readonly extensions: Readonly<Record<string, unknown>>;

  constructor(
    status: number,
    code: ApiErrorCode,
    options: { problem?: ProblemDetails; retryAfterSeconds?: number; cause?: unknown } = {},
  ) {
    super(options.problem?.detail ?? options.problem?.title ?? code, { cause: options.cause });
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fieldErrors = options.problem?.errors ?? [];
    this.requestId = options.problem?.requestId;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.extensions = Object.fromEntries(
      Object.entries(options.problem ?? {}).filter(([key]) => !PROBLEM_MEMBERS.has(key)),
    );
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

/** Spanish (Peru) messages for the codes the UI shows today. Unknown codes fall back by status. */
const MESSAGES: Partial<Record<ApiErrorCode, string>> = {
  NETWORK_ERROR: 'No hay conexión con el servidor. Revisa tu Internet e inténtalo de nuevo.',
  UNEXPECTED_RESPONSE: 'El servidor respondió algo inesperado. Inténtalo de nuevo.',
  VALIDATION_FAILED: 'Revisa los datos ingresados.',
  MALFORMED_JSON: 'La solicitud no es válida. Recarga la página e inténtalo de nuevo.',
  UNAUTHORIZED: 'Tu sesión terminó. Ingresa de nuevo.',
  SESSION_INVALID: 'Tu sesión terminó. Ingresa de nuevo.',
  FORBIDDEN: 'No tienes permiso para realizar esta acción.',
  NOT_FOUND: 'No encontramos lo que buscas.',
  RATE_LIMITED: 'Hiciste demasiados intentos. Espera unos minutos e inténtalo de nuevo.',
  INTERNAL_ERROR: 'Ocurrió un error en el servidor. Inténtalo de nuevo en unos minutos.',
  SERVICE_UNAVAILABLE: 'El servicio no está disponible en este momento. Inténtalo más tarde.',
  DATABASE_UNAVAILABLE: 'El servicio no está disponible en este momento. Inténtalo más tarde.',
  INVALID_CREDENTIALS: 'Usuario o contraseña incorrectos.',
  PASSWORD_CHANGE_REQUIRED: 'Debes cambiar tu contraseña antes de continuar.',
  PASSWORD_REUSE: 'La nueva contraseña debe ser distinta de la actual.',
  INVALID_RESET_TOKEN:
    'El enlace para restablecer la contraseña no es válido o ya venció. Solicita uno nuevo.',
  READ_ONLY_ROLE: 'Tu rol solo permite consultar información.',
  SITE_REQUIRED: 'Selecciona un local para continuar.',
  SITE_FORBIDDEN: 'No tienes acceso a ese local.',
  ORIGIN_MISMATCH: 'La solicitud fue bloqueada por seguridad. Recarga la página.',
  CONFLICT: 'Los datos cambiaron mientras guardabas. Inténtalo de nuevo.',
  SITE_CODE_TAKEN: 'Ya existe un local con ese código.',
  SITE_HAS_ACTIVE_STUDENTS:
    'El local tiene alumnos activos. Trasládalos o dalos de baja antes de eliminarlo.',
  USER_ALREADY_EXISTS:
    'Ya existe un usuario con ese correo (si fue eliminado, restáuralo en lugar de crearlo).',
  LAST_SYSTEM_ADMIN: 'Debe quedar al menos un administrador del sistema activo.',
  CANNOT_MODIFY_SELF: 'No puedes cambiar tu propio rol, estado o locales, ni eliminar tu cuenta.',
  USER_ROLE_NOT_MANAGED:
    'Las cuentas de apoderados y alumnos se gestionan desde su ficha; aquí solo cambia el estado.',
  INVALID_SITE_ASSIGNMENT:
    'Un administrador de local necesita al menos un local; los demás roles no llevan locales.',
  SITE_NOT_ACTIVE: 'El local no está activo. Elige un local activo.',
  STUDENT_ALREADY_EXISTS:
    'Ya existe un alumno con ese documento (si fue eliminado, pide que lo restauren).',
  GUARDIAN_ALREADY_EXISTS:
    'Ya existe un apoderado con ese documento. Búscalo para vincularlo en lugar de crearlo.',
  GUARDIAN_NOT_FOUND: 'No hay un apoderado registrado con ese documento.',
  GUARDIAN_ALREADY_LINKED: 'Ese apoderado ya está vinculado a este alumno.',
  GUARDIAN_LIMIT_REACHED: 'Un alumno puede tener como máximo 4 apoderados.',
  GUARDIAN_HAS_STUDENTS:
    'El apoderado todavía tiene alumnos vinculados. Quítalo de sus fichas antes de eliminarlo.',
  STUDENT_NEEDS_GUARDIAN: 'El alumno debe conservar al menos un apoderado.',
  STUDENT_HAS_ACTIVE_ENROLLMENTS:
    'El alumno tiene matrículas abiertas. Finalízalas antes de trasladarlo, retirarlo o eliminarlo.',
  STUDENT_NOT_ACTIVE:
    'El alumno no está activo. Solo los alumnos activos pueden matricularse o tener cuenta del portal.',
  CONSENT_REQUIRED:
    'Falta el consentimiento del apoderado (tratamiento de datos o uso de imagen) para esta acción.',
  ACCOUNT_ALREADY_EXISTS: 'Ya tiene una cuenta del portal.',
  ACCOUNT_NOT_FOUND: 'Todavía no tiene cuenta del portal.',
  INVALID_IMAGE: 'El archivo no es una imagen válida (JPG, PNG o WebP de hasta 1 MB).',
  STORAGE_UNAVAILABLE:
    'No se pudo guardar o leer la foto en este momento. Inténtalo de nuevo más tarde.',
  GROUP_NAME_TAKEN:
    'Ya existe un grupo con ese nombre en este local (también entre los eliminados).',
  GROUP_NOT_ACTIVE: 'El grupo no está activo. Actívalo o elige otro grupo.',
  GROUP_FULL:
    'El grupo no tiene cupos libres (los alumnos con matrícula pausada conservan su cupo).',
  GROUP_HAS_ACTIVE_ENROLLMENTS:
    'El grupo tiene matrículas abiertas. Finalízalas o cambia a los alumnos de grupo antes de eliminarlo.',
  SCHEDULE_OVERLAP: 'Ese horario se cruza con otro del mismo grupo el mismo día.',
  SCHEDULE_LIMIT_REACHED: 'Un grupo puede tener como máximo 14 horarios por semana.',
  FEE_PLAN_NAME_TAKEN: 'Ya existe un plan con ese nombre en este local.',
  FEE_PLAN_NOT_ACTIVE: 'Ese plan está archivado. Elige un plan activo.',
  FEE_PLAN_IN_USE:
    'El plan tiene matrículas abiertas: no se puede cambiar su modalidad ni bajar su monto por debajo de los descuentos que usan.',
  ENROLLMENT_ALREADY_EXISTS: 'El alumno ya tiene una matrícula abierta en ese grupo.',
  ENROLLMENT_SITE_MISMATCH: 'El alumno, el grupo y el plan deben ser del mismo local.',
  ENROLLMENT_ENDED: 'Esta matrícula ya fue finalizada. Para volver, crea una matrícula nueva.',
  STUDENT_OUT_OF_CATEGORY:
    'El año de nacimiento del alumno está fuera de la categoría del grupo. Marca "Matricular fuera de su categoría" si es intencional.',
  QR_INVALID: 'El código no es un QR válido de la academia.',
  QR_REVOKED:
    'Este QR fue reemplazado por uno nuevo. Pide al alumno o a su apoderado que muestre el QR actual.',
  NO_CLASS_NOW: 'El alumno no tiene clase en este horario.',
  // B13
  STUDENT_NOT_ENROLLED: 'El alumno no tiene una matrícula vigente en este local.',
  ENROLLMENT_PAUSED: 'La matrícula del alumno está en pausa.',
  STUDENT_ON_LEAVE: 'El alumno está en descanso en esa fecha.',
  INSTALLMENTS_INVALID:
    'Las partes del pago a cuenta no son válidas: deben sumar el monto del cargo y tener fechas en orden, dentro de los 60 días.',
  UNIFORM_ALREADY_DELIVERED: 'El uniforme de este cargo ya figura como entregado.',
  DELIVERY_REVOKED: 'Esta entrega ya fue anulada.',
  LEAVE_OVERLAP: 'La matrícula ya tiene un descanso en esas fechas.',
  LEAVE_HAS_ATTENDANCE: 'Hay asistencias registradas en esas fechas. Elige otras fechas.',
  LEAVE_NOT_OPEN: 'Este descanso ya terminó o fue anulado y no se puede cambiar.',
  NO_OVERDUE_DEBT: 'El alumno no tiene pagos vencidos.',
  GUARDIAN_WITHOUT_EMAIL: 'El alumno no tiene un apoderado que reciba avisos.',
  GUARDIAN_WITHOUT_WHATSAPP:
    'El apoderado no tiene un celular que pueda recibir WhatsApp. Corrige su número en su ficha.',
  EMAIL_TEMPLATE_DISABLED: 'El envío de correos de deuda está desactivado en el servidor.',
  NOT_ENROLLED:
    'El alumno no tiene una matrícula vigente en ese grupo para esa fecha (o la tiene pausada).',
  ATTENDANCE_ALREADY_RECORDED:
    'El alumno ya tiene una asistencia en ese grupo ese día. Corrígela en lugar de registrar otra.',
  CLIENT_REF_CONFLICT: 'La lectura se cruzó con otra. Vuelve a intentarlo.',
  DEVICE_REVOKED: 'Este dispositivo fue bloqueado. Pide a un administrador que lo revise.',
  MAKEUP_CREDIT_UNAVAILABLE:
    'Ese crédito de recuperación ya no está disponible (se usó, venció o fue anulado).',
  CHARGE_NOT_OPEN:
    'Una de las cuotas elegidas ya no está pendiente (se pagó o se exoneró). Vuelve a elegir.',
  PAYMENT_ALREADY_VOIDED: 'Este pago ya fue anulado.',
  ENROLLMENT_NOT_BILLABLE:
    'Esa matrícula no genera mensualidades (no está activa o no tiene un plan mensual).',
  CLASS_ALREADY_CANCELLED: 'Esa clase ya está cancelada (el día completo o ese horario).',
  NO_CLASS_ON_DATE: 'El grupo no tiene clase ese día (o en ese horario).',
  CANCELLATION_REVOKED: 'Esta cancelación ya fue revertida.',
  EMAIL_NOT_RETRYABLE:
    'Ese correo ya no se puede reintentar: solo los fallidos de un tipo activado (nunca el de restablecer contraseña).',
  REPORT_TOO_LARGE:
    'El reporte tiene más de 20 000 filas. Acota las fechas, el grupo o el local e inténtalo de nuevo.',
  // F17 · bulk load (B15)
  PAYLOAD_TOO_LARGE: 'El archivo pesa más de 5 MB.',
  UNSUPPORTED_MEDIA_TYPE: 'El archivo no es un Excel (.xlsx).',
  IMPORT_FILE_INVALID: 'El archivo no sigue la plantilla.',
  IMPORT_PREVIEW_MISMATCH: 'El archivo cambió desde la revisión. Revísalo de nuevo.',
  IMPORT_ALREADY_APPLIED: 'Este archivo ya se cargó (está en "Cargas anteriores").',
  IMPORT_NOTHING_TO_LOAD:
    'No hay nada nuevo que cargar: los alumnos ya están registrados o todas sus filas tienen errores.',
  // B40 · multitenant: the subdomain has no academy
  ACADEMY_NOT_FOUND: 'No encontramos esta academia. Revisa la dirección del enlace.',
  // F22 · plans and subscription (B17)
  SUBSCRIPTION_SUSPENDED:
    'El servicio de la academia está suspendido. El administrador del sistema puede renovarlo en "Mi plan".',
  PLAN_STUDENT_LIMIT:
    'Llegaste al límite de alumnos de tu plan. Para agregar más, mejora el plan en "Mi plan".',
  LICENSE_INVALID:
    'La licencia no es válida. Cópiala de nuevo completa, tal como te la envió Acadexy (empieza con ALQL1).',
  LICENSE_INSTANCE_MISMATCH:
    'Esta licencia es de otra instalación. Pide a Acadexy la licencia con el código de esta instalación.',
  LICENSE_OUTDATED:
    'Esta licencia es más antigua que la que ya está activa. Usa la licencia más reciente que te envió Acadexy.',
  LICENSE_CUSTOMER_MISMATCH:
    'La licencia es para otro documento (DNI, CE o RUC). Revisa los datos de facturación o pide a Acadexy una licencia a nombre de quien paga.',
  LICENSE_NOT_CONFIGURED:
    'Esta instalación todavía no puede activar licencias. Escríbele a Acadexy para que la configure.',
  ACADEMY_PROFILE_REQUIRED: 'Primero completa los datos de facturación y contrato de la academia.',
  LEGAL_DOCUMENT_CHANGED:
    'Un documento cambió mientras lo leías. Te mostramos la versión actual: revísala y acéptala de nuevo.',
  LEGAL_ACCEPTANCE_REQUIRED:
    'Debes aceptar los términos del servicio y el contrato de encargo de tratamiento de datos.',
  LEGAL_TEMPLATE_INCOMPLETE:
    'Los documentos legales no están completos en esta instalación. Escríbele a Acadexy.',
  PERSON_ANONYMIZED:
    'Sus datos personales se anonimizaron al terminar el plazo de conservación: ya no se puede restaurar. Regístralo de nuevo si vuelve.',
};

function fallbackByStatus(status: number): string {
  if (status === 401) return MESSAGES.UNAUTHORIZED as string;
  if (status === 403) return MESSAGES.FORBIDDEN as string;
  if (status === 404) return MESSAGES.NOT_FOUND as string;
  if (status === 429) return MESSAGES.RATE_LIMITED as string;
  if (status >= 500) return MESSAGES.INTERNAL_ERROR as string;
  return 'No se pudo completar la acción. Revisa los datos e inténtalo de nuevo.';
}

/** User-facing message for any error (never shows raw API/English text). */
export function errorMessage(error: unknown): string {
  if (!isApiError(error)) return MESSAGES.UNEXPECTED_RESPONSE as string;
  const base = MESSAGES[error.code] ?? fallbackByStatus(error.status);
  if (error.code === 'PLAN_STUDENT_LIMIT') {
    const { limit, used, trial } = error.extensions;
    if (typeof limit === 'number' && typeof used === 'number') {
      // F29: the free trial has the Básico limit, so only a bigger plan makes room (B24).
      if (trial === true) {
        return `La prueba gratis permite ${limit} alumnos y ya tienes ${used}. Para agregar más, elige el plan Estándar o Ilimitado en "Mi plan" o retira alumnos que ya no vienen.`;
      }
      return `Tu plan permite ${limit} alumnos y ya tienes ${used}. Para agregar más, mejora el plan en "Mi plan" o retira alumnos que ya no vienen.`;
    }
  }
  if (error.code === 'RATE_LIMITED' && error.retryAfterSeconds) {
    const minutes = Math.max(1, Math.ceil(error.retryAfterSeconds / 60));
    return `Hiciste demasiados intentos. Inténtalo de nuevo en ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}.`;
  }
  return base;
}
