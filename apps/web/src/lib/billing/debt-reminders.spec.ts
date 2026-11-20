import { describe, expect, it } from 'vitest';
import {
  bulkDoneMessage,
  hasOverdue,
  previewLines,
  reminderDoneMessage,
  testModeNotice,
} from './debt-reminders';

const preview = {
  overdueStudents: 12,
  alreadySentToday: 3,
  withoutRecipient: 1,
  toSend: 8,
  emailEnabled: true,
  provider: 'mailtrap',
};

describe('F16 · debt reminder texts', () => {
  it('hasOverdue only for a positive amount', () => {
    expect(hasOverdue('120.00')).toBe(true);
    expect(hasOverdue('0.00')).toBe(false);
    expect(hasOverdue(null)).toBe(false);
    expect(hasOverdue(undefined)).toBe(false);
    expect(hasOverdue('abc')).toBe(false);
  });

  it('one student: queued vs already sent today', () => {
    expect(
      reminderDoneMessage(
        { studentId: 's', outcome: 'QUEUED', overdueAmount: '240.00' },
        'Mateo Quispe',
      ),
    ).toMatch(/Se envió el aviso de deuda de Mateo Quispe \(S\/\s?240\.00 vencido\)/);
    expect(
      reminderDoneMessage(
        { studentId: 's', outcome: 'ALREADY_SENT', overdueAmount: '240.00' },
        'Mateo Quispe',
      ),
    ).toMatch(/Hoy ya se envió un aviso de deuda a la familia de Mateo Quispe/);
  });

  it('preview lines with singular and plural', () => {
    expect(previewLines(preview)).toEqual([
      '12 alumnos tienen pagos vencidos.',
      '3 ya recibieron el aviso hoy (no se repite).',
      '1 alumno no tiene un apoderado con correo que reciba avisos.',
      'Se enviarán 8 correos, uno por alumno, al apoderado principal.',
    ]);
    expect(
      previewLines({
        ...preview,
        overdueStudents: 1,
        alreadySentToday: 0,
        withoutRecipient: 0,
        toSend: 1,
      }),
    ).toEqual([
      '1 alumno tiene pagos vencidos.',
      'Se enviarán 1 correo, uno por alumno, al apoderado principal.',
    ]);
    expect(previewLines({ ...preview, toSend: 0 }).at(-1)).toBe(
      'No hay correos nuevos para enviar.',
    );
  });

  it('test mode only when the provider is not real Mailtrap', () => {
    expect(testModeNotice(preview)).toBeNull();
    expect(testModeNotice({ ...preview, provider: 'log' })).toMatch(/no salen del servidor/);
    expect(testModeNotice({ ...preview, provider: 'mailtrap-sandbox' })).toMatch(
      /bandeja de prueba de Mailtrap/,
    );
  });

  it('bulk result', () => {
    expect(bulkDoneMessage({ queued: 8, alreadySent: 3, withoutRecipient: 1 })).toBe(
      'Se enviaron 8 avisos de deuda. 3 ya lo habían recibido hoy. 1 sin apoderado con correo.',
    );
    expect(bulkDoneMessage({ queued: 0, alreadySent: 0, withoutRecipient: 0 })).toBe(
      'No se enviaron correos nuevos.',
    );
  });
});
