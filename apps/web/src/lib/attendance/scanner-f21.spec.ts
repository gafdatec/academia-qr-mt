import { describe, expect, it } from 'vitest';
import { scanResult } from '@/test/attendance-fixtures';
import { STUDENT_ID } from '@/test/fixtures';
import {
  createWedge,
  looksLikeCapsLock,
  looksLikeWrongLayout,
  WEDGE_MAX_GAP_MS,
  WEDGE_STALL_MS,
} from './keyboard-wedge';
import { createRepeatGuard, REPEAT_NOTICE_MS, REPEAT_SILENT_MS } from './repeat-guard';
import { FLASH_MS, flashOf, isDone, isNewRecord, repeatFlash } from './scan-flash';
import { localRejection } from './scan-outcome';

const CODE = 'ALQR1.AZ09-_azAZ09-_azAZ09.1.sig-_abcdefghijklmnop';
const STUDENT = { id: STUDENT_ID, firstName: 'Mateo', lastName: 'Quispe Huamán' };

/** Types `text` + Enter with `gap` ms between keys; returns what the wedge read. */
function type(text: string, gap: number, start = 1000) {
  const wedge = createWedge();
  let at = start;
  for (const key of text) {
    wedge.push(key, at);
    at += gap;
  }
  return wedge.push('Enter', at);
}

describe('F21 · keyboard wedge (USB / Bluetooth readers)', () => {
  it('a fast burst ending in Enter or Tab is a reading', () => {
    expect(type(CODE, 5)).toBe(CODE);
    const wedge = createWedge();
    CODE.split('').forEach((key, i) => {
      wedge.push(key, i * 3);
    });
    expect(wedge.push('Tab', CODE.length * 3)).toBe(CODE);
  });

  it('a person typing (slow), short texts and a late Enter are not readings', () => {
    expect(type(CODE, 120)).toBeNull();
    expect(type('ALQR1.short', 5)).toBeNull();
    const wedge = createWedge();
    CODE.split('').forEach((key, i) => {
      wedge.push(key, i * 5);
    });
    // F24: a busy page may delay the Enter up to WEDGE_STALL_MS; later than that it is not one.
    expect(wedge.push('Enter', CODE.length * 5 + WEDGE_STALL_MS + 1)).toBeNull();
  });

  it('a pause restarts the burst; Shift and other named keys do not break it', () => {
    const wedge = createWedge();
    for (const key of 'garbage') wedge.push(key, 0);
    let at = WEDGE_MAX_GAP_MS * 10;
    for (const key of CODE) {
      wedge.push('Shift', at);
      wedge.push(key, at);
      at += 4;
    }
    expect(wedge.push('Enter', at)).toBe(CODE);
  });

  it('drops texts longer than 512 characters and reports a burst in progress', () => {
    expect(type('A'.repeat(600), 1)).toBeNull();
    const wedge = createWedge();
    expect(wedge.reading).toBe(false);
    wedge.push('A', 0);
    wedge.push('L', 2);
    expect(wedge.reading).toBe(true);
    wedge.reset();
    expect(wedge.reading).toBe(false);
  });

  it('recognises another keyboard language and Caps Lock', () => {
    expect(looksLikeWrongLayout("ALQR1.AZ09'?azAZ.1.sig'")).toBe(true);
    expect(looksLikeWrongLayout('ALQR1.AZ09/azAZ.1.sig')).toBe(true);
    expect(looksLikeWrongLayout(CODE)).toBe(false);
    expect(looksLikeWrongLayout('https://example.com/?a=1')).toBe(false);
    expect(looksLikeCapsLock('alqr1.az09-_AZaz.1.SIG')).toBe(true);
    expect(looksLikeCapsLock(CODE)).toBe(false);
    expect(localRejection('layout')).toMatchObject({
      title: 'El lector usa otro idioma de teclado',
    });
    expect(localRejection('caps-lock')).toMatchObject({ title: 'Bloq Mayús está activado' });
  });
});

describe('F21 · repeat guard', () => {
  it('ignores the same code for a moment, then ONE local notice, then the API again', () => {
    const guard = createRepeatGuard();
    expect(guard.check(CODE, 0)).toEqual({ action: 'read' });
    guard.answered(CODE, 0, true, 'Mateo Quispe Huamán');
    expect(guard.check(CODE, REPEAT_SILENT_MS - 1)).toEqual({ action: 'ignore' });
    expect(guard.check(CODE, 12_000)).toEqual({
      action: 'notice',
      seconds: 12,
      name: 'Mateo Quispe Huamán',
    });
    expect(guard.check(CODE, 15_000)).toEqual({ action: 'ignore' });
    expect(guard.check(CODE, REPEAT_NOTICE_MS)).toEqual({ action: 'read' });
    expect(guard.check('ALQR1.other', 3000)).toEqual({ action: 'read' });
  });

  it('refusals and errors only get the short silent window; clear() forgets the code', () => {
    const guard = createRepeatGuard();
    guard.answered(CODE, 0, false, null);
    expect(guard.check(CODE, 500)).toEqual({ action: 'ignore' });
    expect(guard.check(CODE, REPEAT_SILENT_MS)).toEqual({ action: 'read' });
    guard.answered(CODE, 0, true, null);
    guard.clear();
    expect(guard.check(CODE, 100)).toEqual({ action: 'read' });
  });
});

describe('F21 · answer over the camera', () => {
  it('present closes by itself with the success sound; late is amber', () => {
    const present = flashOf({ kind: 'recorded', result: scanResult() });
    expect(present).toMatchObject({
      tone: 'success',
      title: 'Asistencia registrada',
      sticky: false,
      ms: FLASH_MS.success,
      cue: 'success',
      debt: null,
    });
    expect(present?.detail).toMatch(/^\d{2}:\d{2} · Sub-12 tarde$/);
    const late = scanResult();
    late.attendance = { ...late.attendance, status: 'LATE' };
    expect(flashOf({ kind: 'recorded', result: late })).toMatchObject({
      tone: 'warning',
      title: 'Tardanza registrada',
      sticky: false,
    });
  });

  it('an overdue fee waits for "Entendido" with the debt sound', () => {
    const result = scanResult({
      debt: { hasOverdue: true, overdueCharges: 2, overdueAmount: '240.00' },
    });
    const flash = flashOf({ kind: 'recorded', result });
    expect(flash).toMatchObject({ tone: 'warning', sticky: true, cue: 'debt' });
    expect(flash?.debt).toMatch(/S\/\s?240\.00/);
    // Already recorded: the fee is shown again, but it does not stop the line.
    expect(flashOf({ kind: 'already', result })).toMatchObject({
      tone: 'neutral',
      title: 'Ya tenía asistencia',
      sticky: false,
      cue: 'again',
    });
  });

  it('refusals and no-class wait for "Entendido"; the red alarm has no flash', () => {
    expect(flashOf(localRejection('signature'))).toMatchObject({
      tone: 'danger',
      title: 'No se registró',
      sticky: true,
      cue: 'error',
    });
    expect(flashOf({ kind: 'retry', message: 'x' })).toMatchObject({ sticky: true });
    expect(
      flashOf({ kind: 'no-class', student: STUDENT, todaySlots: [], makeupCredits: 0 }),
    ).toMatchObject({ tone: 'warning', title: 'Sin clase ahora', sticky: true });
    expect(
      flashOf({
        kind: 'rejected',
        title: 'ALUMNO NO MATRICULADO',
        message: 'x',
        student: STUDENT,
        alarm: 'not-enrolled',
      }),
    ).toBeNull();
  });

  it('offline answers: saved on the phone, already saved, refused', () => {
    const queued = {
      kind: 'offline' as const,
      result: {
        kind: 'queue' as const,
        stored: true,
        student: STUDENT,
        group: null,
        status: 'PRESENT' as const,
        debt: null,
      },
    };
    expect(flashOf(queued)).toMatchObject({ title: 'Guardado en el celular', sticky: false });
    expect(isNewRecord(queued)).toBe(true);
    const notStored = { ...queued, result: { ...queued.result, stored: false } };
    expect(flashOf(notStored)).toMatchObject({ tone: 'danger', sticky: true });
    expect(isNewRecord(notStored)).toBe(false);
    const already = {
      kind: 'offline' as const,
      result: { kind: 'already' as const, student: STUDENT, groupName: null, stored: false },
    };
    expect(flashOf(already)).toMatchObject({ title: 'Ya tenía asistencia', cue: 'again' });
    expect(isDone(already)).toBe(true);
    expect(isNewRecord(already)).toBe(false);
  });

  it('counts only new records and repeats get a local notice', () => {
    expect(isNewRecord({ kind: 'recorded', result: scanResult() })).toBe(true);
    expect(isNewRecord({ kind: 'already', result: scanResult() })).toBe(false);
    expect(isDone({ kind: 'already', result: scanResult() })).toBe(true);
    expect(isDone(localRejection('format'))).toBe(false);
    expect(repeatFlash(12, 'Mateo Quispe Huamán')).toMatchObject({
      title: 'Ya leído hace 12 s',
      detail: 'Mateo Quispe Huamán · no se registra dos veces',
      cue: 'again',
      sticky: false,
    });
  });
});
