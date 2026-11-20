import type { AttendancePersonRef } from '@alq/shared';
import { formatMoney } from '@/lib/format';
import { formatLimaTime } from './labels';
import { scanAlarm } from './scan-alarm';
import type { ScanOutcome } from './scan-outcome';

/**
 * F21 · the big answer drawn over the camera after every reading (client feedback 19-nov-2026:
 * the result card was below the camera, out of sight, and a good reading made no sound).
 * Pure: unit-tested. Texts differ from the result card below (same words would be read twice).
 */
export type ScanCue = 'success' | 'again' | 'debt' | 'error' | 'alarm';
export type FlashTone = 'success' | 'warning' | 'neutral' | 'danger';

export interface Flash {
  tone: FlashTone;
  title: string;
  detail: string | null;
  student: AttendancePersonRef | null;
  photoUrl: string | null;
  /** "S/ 240.00" when the student has an overdue fee. */
  debt: string | null;
  /** Waits for "Entendido" (debt alert, refusals); otherwise closes by itself after `ms`. */
  sticky: boolean;
  ms: number;
  cue: ScanCue;
}

/** How long a flash that closes by itself stays on screen. */
export const FLASH_MS = { success: 1500, late: 2000, again: 2500, queued: 2000 } as const;

const auto = (
  tone: FlashTone,
  title: string,
  ms: number,
  cue: ScanCue,
  rest: Partial<Flash> = {},
): Flash => ({
  tone,
  title,
  detail: null,
  student: null,
  photoUrl: null,
  debt: null,
  sticky: false,
  ms,
  cue,
  ...rest,
});

const stop = (tone: FlashTone, title: string, rest: Partial<Flash> = {}): Flash => ({
  ...auto(tone, title, 0, 'error', rest),
  sticky: true,
});

const REVIEW = 'Revisa el detalle debajo de la cámara.';

/** Null for the red enrollment alarm: it has its own full-screen dialog (F16). */
export function flashOf(outcome: ScanOutcome): Flash | null {
  if (scanAlarm(outcome)) return null;
  switch (outcome.kind) {
    case 'recorded':
    case 'already': {
      const { attendance, student, debt } = outcome.result;
      const late = attendance.status === 'LATE';
      const time = formatLimaTime(attendance.checkedInAt);
      const rest = {
        student,
        photoUrl: student.photoUrl ?? null,
        debt: debt.hasOverdue ? formatMoney(debt.overdueAmount) : null,
      };
      if (outcome.kind === 'already') {
        return auto('neutral', 'Ya tenía asistencia', FLASH_MS.again, 'again', {
          ...rest,
          detail: `Registrado a las ${time}`,
        });
      }
      const title = late ? 'Tardanza registrada' : 'Asistencia registrada';
      const detail = `${time} · ${attendance.group.name}`;
      if (rest.debt) return { ...stop('warning', title, { ...rest, detail }), cue: 'debt' };
      return auto(
        late ? 'warning' : 'success',
        title,
        late ? FLASH_MS.late : FLASH_MS.success,
        'success',
        { ...rest, detail },
      );
    }
    case 'no-class':
      return stop('warning', 'Sin clase ahora', { student: outcome.student, detail: REVIEW });
    case 'retry':
    case 'rejected':
      return stop('danger', 'No se registró', {
        student: outcome.kind === 'rejected' ? outcome.student : null,
        detail: REVIEW,
      });
    case 'offline':
      return offlineFlash(outcome.result);
  }
}

function offlineFlash(result: Extract<ScanOutcome, { kind: 'offline' }>['result']): Flash {
  if (result.kind === 'queue' && result.stored) {
    const rest = {
      student: result.student,
      detail: 'Sin conexión: se enviará al volver la conexión',
      debt: result.debt ? formatMoney(result.debt.overdueAmount) : null,
    };
    if (rest.debt) return { ...stop('warning', 'Guardado en el celular', rest), cue: 'debt' };
    return auto(
      result.status === 'LATE' ? 'warning' : 'success',
      'Guardado en el celular',
      FLASH_MS.queued,
      'success',
      rest,
    );
  }
  if (result.kind === 'already') {
    return auto('neutral', 'Ya tenía asistencia', FLASH_MS.again, 'again', {
      student: result.student,
      detail: 'Guardada antes en este celular',
    });
  }
  if (result.kind === 'no-class') {
    return stop('warning', 'Sin clase ahora', { student: result.student, detail: REVIEW });
  }
  return stop('danger', 'No se registró', {
    student: result.kind === 'refused' ? result.student : null,
    detail: REVIEW,
  });
}

/** The same code again within 30 s: answered on the phone, nothing is sent. */
export function repeatFlash(seconds: number, name: string | null): Flash {
  return auto('neutral', `Ya leído hace ${seconds} s`, FLASH_MS.again, 'again', {
    detail: name ? `${name} · no se registra dos veces` : 'No se registra dos veces',
  });
}

/** Counts towards "registrados en esta sesión". */
export function isNewRecord(outcome: ScanOutcome): boolean {
  return (
    outcome.kind === 'recorded' ||
    (outcome.kind === 'offline' && outcome.result.kind === 'queue' && outcome.result.stored)
  );
}

/** Recorded now or before: a repeat of this code gets the local "Ya leído" notice. */
export function isDone(outcome: ScanOutcome): boolean {
  return (
    isNewRecord(outcome) ||
    outcome.kind === 'already' ||
    (outcome.kind === 'offline' && outcome.result.kind === 'already')
  );
}
