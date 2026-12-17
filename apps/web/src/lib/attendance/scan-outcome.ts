import type { AttendancePersonRef, AttendanceScanResultDto } from '@alq/shared';
import { z } from 'zod';
import { errorMessage, isApiError } from '@/lib/api/errors';
import { formatDate } from '@/lib/format';
import type { OfflineScanResult } from '@/lib/offline/capture';
import type { LocalRefusal } from './local-check';

/** What the scanner shows after one reading (pure: unit-tested). */
export type ScanOutcome =
  | { kind: 'recorded'; result: AttendanceScanResultDto }
  | { kind: 'already'; result: AttendanceScanResultDto }
  | {
      kind: 'no-class';
      student: AttendancePersonRef;
      todaySlots: NoClassSlot[];
      /** Makeup credits available today (B10): offer a makeup class. */
      makeupCredits: number;
    }
  | {
      kind: 'rejected';
      title: string;
      message: string;
      student: AttendancePersonRef | null;
      /** F16: no enrollment in force → full-screen red alarm (never a manual record). */
      alarm?: EnrollmentAlarm;
    }
  /** Network/server trouble: the same reading may be sent again with the SAME clientRef. */
  | { kind: 'retry'; message: string }
  /** F7: the API could not be reached; the phone judged it from its copy (provisional). */
  | { kind: 'offline'; result: OfflineScanResult };

/** B13 refusals of the enrollment rules (online codes and the offline copy alike). */
export type EnrollmentAlarm = 'not-enrolled' | 'paused' | 'on-leave';

export interface NoClassSlot {
  groupId: string;
  groupName: string;
  startTime: string;
  endTime: string;
}

const PersonSchema = z.object({
  id: z.uuid(),
  firstName: z.string().max(200),
  lastName: z.string().max(200),
});
const SlotSchema = z.object({
  groupId: z.uuid(),
  groupName: z.string().max(200),
  startTime: z.string().max(5),
  endTime: z.string().max(5),
});
const NoClassSchema = z.object({
  student: PersonSchema,
  todaySlots: z.array(SlotSchema).max(50).catch([]),
  makeupCredits: z.int().min(0).max(1000).catch(0),
});

/** A `YYYY-MM-DD` extension of a problem (untrusted: anything else is ignored). */
function isoDateOf(value: unknown): string | null {
  const parsed = z.iso.date().safeParse(value);
  return parsed.success ? parsed.data : null;
}

function personOf(extensions: Readonly<Record<string, unknown>>): AttendancePersonRef | null {
  const parsed = PersonSchema.safeParse(extensions.student);
  return parsed.success ? parsed.data : null;
}

export function scanSucceeded(result: AttendanceScanResultDto): ScanOutcome {
  return result.result === 'RECORDED' ? { kind: 'recorded', result } : { kind: 'already', result };
}

/**
 * Local refusals: nothing was sent to the API. F21: `layout` / `caps-lock` = a USB or Bluetooth
 * reader typed the code with another keyboard language or with Caps Lock on.
 */
export function localRejection(reason: LocalRefusal | 'layout' | 'caps-lock'): ScanOutcome {
  if (reason === 'other-academy') {
    return {
      kind: 'rejected',
      title: 'Es el QR de otra academia',
      message: 'Pide al alumno que muestre el QR de su cuenta en esta academia.',
      student: null,
    };
  }
  if (reason === 'layout') {
    return {
      kind: 'rejected',
      title: 'El lector usa otro idioma de teclado',
      message:
        'Configura el lector USB o Bluetooth con el mismo idioma de teclado que este equipo (por ejemplo, Español Latinoamérica) y vuelve a leer el QR.',
      student: null,
    };
  }
  if (reason === 'caps-lock') {
    return {
      kind: 'rejected',
      title: 'Bloq Mayús está activado',
      message:
        'Desactiva Bloq Mayús en el teclado de este equipo y vuelve a leer el QR con el lector.',
      student: null,
    };
  }
  return reason === 'format'
    ? {
        kind: 'rejected',
        title: 'No es un QR de la academia',
        message: 'Pide al alumno que muestre el QR de su cuenta del portal.',
        student: null,
      }
    : {
        kind: 'rejected',
        title: 'QR no válido',
        message: 'La firma del código no es correcta: puede estar dañado o ser una copia alterada.',
        student: null,
      };
}

/** Maps an error of `POST /attendance/scan` to what the scanner shows. */
export function scanFailed(error: unknown): ScanOutcome {
  if (!isApiError(error)) return { kind: 'retry', message: errorMessage(error) };
  const student = personOf(error.extensions);
  switch (error.code) {
    case 'NO_CLASS_NOW': {
      const parsed = NoClassSchema.safeParse(error.extensions);
      if (parsed.success) return { kind: 'no-class', ...parsed.data };
      return {
        kind: 'rejected',
        title: 'Sin clase en este horario',
        message: errorMessage(error),
        student,
      };
    }
    // B13: no enrollment in force. Red alert, never a manual record.
    case 'STUDENT_NOT_ENROLLED': {
      const startsOn = isoDateOf(error.extensions.startsOn);
      return {
        kind: 'rejected',
        title: 'ALUMNO NO MATRICULADO',
        message: startsOn
          ? `Su matrícula empieza el ${formatDate(startsOn)}. No se registró asistencia.`
          : 'No tiene una matrícula vigente en este local. No se registró asistencia.',
        student,
        alarm: 'not-enrolled',
      };
    }
    case 'ENROLLMENT_PAUSED':
      return {
        kind: 'rejected',
        title: 'Matrícula en pausa',
        message: 'La matrícula del alumno está en pausa. No se registró asistencia.',
        student,
        alarm: 'paused',
      };
    case 'STUDENT_ON_LEAVE': {
      const until = isoDateOf(error.extensions.leaveUntil);
      return {
        kind: 'rejected',
        title: 'Alumno en descanso',
        message: until
          ? `Está en descanso hasta el ${formatDate(until)}. No se registró asistencia.`
          : 'El alumno está en descanso. No se registró asistencia.',
        student,
        alarm: 'on-leave',
      };
    }
    case 'QR_INVALID':
      return localRejection('signature');
    case 'QR_REVOKED':
      return { kind: 'rejected', title: 'QR reemplazado', message: errorMessage(error), student };
    case 'STUDENT_NOT_ACTIVE':
      return {
        kind: 'rejected',
        title: 'Alumno no activo',
        message: 'El alumno está suspendido o retirado: no se registra su asistencia.',
        student,
      };
    case 'NOT_FOUND':
      return {
        kind: 'rejected',
        title: 'No es alumno de este local',
        message: 'El alumno no está registrado en el local seleccionado.',
        student,
      };
    case 'CLIENT_REF_CONFLICT':
      // A new reading gets a new clientRef: never resend this one.
      return { kind: 'rejected', title: 'Lectura repetida', message: errorMessage(error), student };
    case 'NETWORK_ERROR':
    case 'RATE_LIMITED':
      return { kind: 'retry', message: errorMessage(error) };
    default:
      if (error.status >= 500 || error.code === 'UNEXPECTED_RESPONSE') {
        return { kind: 'retry', message: errorMessage(error) };
      }
      return { kind: 'rejected', title: 'No se registró', message: errorMessage(error), student };
  }
}

/**
 * F7 hybrid scanner: errors after which the reading goes to the offline queue with the SAME
 * clientRef (no connection, or the server failed and may or may not have recorded it — the queue
 * then gets `duplicate`). A 429 is not queued: the API is up, the admin retries.
 */
export function shouldQueueOffline(error: unknown): boolean {
  if (!isApiError(error)) return false;
  if (error.code === 'NETWORK_ERROR' || error.code === 'UNEXPECTED_RESPONSE') return true;
  return error.status >= 500;
}
