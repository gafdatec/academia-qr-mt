import type { AttendancePersonRef } from '@alq/shared';
import { formatDate } from '@/lib/format';
import type { EnrollmentAlarm, ScanOutcome } from './scan-outcome';

/**
 * F16 · full-screen red alarm of the scanner (client feedback 16-nov-2026: a student without an
 * enrollment in force passed with a saved QR). Same answer online (B13 409 codes) and offline
 * (the phone's copy). Pure: unit-tested.
 */
export interface ScanAlarm {
  reason: EnrollmentAlarm;
  title: string;
  message: string;
  student: AttendancePersonRef | null;
  /** True when the phone judged it from its copy (no connection). */
  fromCopy: boolean;
}

const TITLES: Record<EnrollmentAlarm, string> = {
  'not-enrolled': 'ALUMNO NO MATRICULADO',
  paused: 'MATRÍCULA EN PAUSA',
  'on-leave': 'ALUMNO EN DESCANSO',
};

/** Long pattern, clearly different from the short buzz of a good reading. */
export const ALARM_VIBRATION = [400, 150, 400, 150, 400];

export function scanAlarm(outcome: ScanOutcome | null): ScanAlarm | null {
  if (!outcome) return null;
  if (outcome.kind === 'rejected' && outcome.alarm) {
    return {
      reason: outcome.alarm,
      title: TITLES[outcome.alarm],
      message: outcome.message,
      student: outcome.student,
      fromCopy: false,
    };
  }
  if (outcome.kind !== 'offline' || outcome.result.kind !== 'refused') return null;
  const { reason, student, until } = outcome.result;
  if (reason !== 'not-enrolled' && reason !== 'paused' && reason !== 'on-leave') return null;
  return {
    reason,
    title: TITLES[reason],
    message:
      reason === 'not-enrolled'
        ? 'Según la copia de este celular no tiene una matrícula vigente en este local.'
        : reason === 'paused'
          ? 'La matrícula del alumno está en pausa.'
          : until
            ? `Está en descanso hasta el ${formatDate(until)}.`
            : 'El alumno está en descanso.',
    student,
    fromCopy: true,
  };
}
