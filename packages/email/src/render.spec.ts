import { describe, expect, it } from 'vitest';
import { EmailPayloadError, isRenderable, renderEmail } from './index.js';

const appUrl = 'https://asistencia.example.pe';

const attendance = {
  guardianFirstName: 'Rosa',
  studentFirstName: 'Mateo',
  studentLastName: 'Quispe',
  siteName: 'Lima Centro',
  groupName: 'Sub-10 A',
  sessionDate: '2026-11-11',
  localTime: '16:05',
  status: 'PRESENT',
  debt: { hasOverdue: false, overdueCharges: 0, overdueAmount: '0.00' },
};

describe('renderEmail', () => {
  it('attendance: html + text in Spanish, portal link on APP_URL, no debt block when paid up', async () => {
    const out = await renderEmail('ATTENDANCE_CONFIRMATION', attendance, { appUrl });
    expect(out.html).toContain('lang="es"');
    expect(out.html).toContain('Mateo Quispe');
    expect(out.html).toContain('11/11/2026');
    expect(out.html).toContain('href="https://asistencia.example.pe/portal"');
    expect(out.html).not.toContain('Cuota pendiente');
    expect(out.text).toContain('ASISTENCIA REGISTRADA');
    expect(out.text).toContain('Presente');
  });

  it('attendance: overdue debt adds the alert; LATE is shown', async () => {
    const out = await renderEmail(
      'ATTENDANCE_CONFIRMATION',
      {
        ...attendance,
        status: 'LATE',
        debt: { hasOverdue: true, overdueCharges: 2, overdueAmount: '180.50' },
      },
      { appUrl },
    );
    expect(out.text).toContain('Cuota pendiente');
    expect(out.text).toContain('2 cuotas vencidas por S/ 180.50');
    expect(out.text).toContain('Tarde');
  });

  it('escapes HTML coming from the data (names, groups)', async () => {
    const out = await renderEmail(
      'ATTENDANCE_CONFIRMATION',
      { ...attendance, studentFirstName: '<script>alert(1)</script>', groupName: '"><img src=x>' },
      { appUrl },
    );
    expect(out.html).not.toContain('<script>alert(1)</script>');
    expect(out.html).not.toContain('<img src=x>');
    expect(out.html).toContain('&lt;script&gt;');
  });

  it('password reset: only links to APP_URL', async () => {
    const ok = await renderEmail(
      'PASSWORD_RESET',
      {
        firstName: 'Ana',
        resetUrl: `${appUrl}/restablecer-contrasena?token=abc`,
        expiresInMinutes: 30,
      },
      { appUrl },
    );
    expect(ok.html).toContain('restablecer-contrasena?token=abc');
    expect(ok.text).toContain('30 minutos');
    await expect(
      renderEmail(
        'PASSWORD_RESET',
        { firstName: 'Ana', resetUrl: 'https://evil.example/reset', expiresInMinutes: 30 },
        { appUrl },
      ),
    ).rejects.toBeInstanceOf(EmailPayloadError);
  });

  it('receipt and class cancelled render (off by default, ready to switch on)', async () => {
    const receipt = await renderEmail(
      'PAYMENT_RECEIPT',
      {
        guardianFirstName: 'Rosa',
        receiptNumber: 'LIM-000123',
        studentFirstName: 'Mateo',
        studentLastName: 'Quispe',
        siteName: 'Lima',
        amount: '170.00',
        method: 'YAPE',
        paidOn: '2026-11-10',
        allocations: [{ description: 'Mensualidad', amount: '170.00' }],
      },
      { appUrl },
    );
    expect(receipt.text).toContain('LIM-000123');
    expect(receipt.text).toContain('Yape');
    const cancelled = await renderEmail(
      'CLASS_CANCELLED',
      {
        guardianFirstName: 'Rosa',
        siteName: 'Lima',
        groupName: 'Sub-10 A',
        sessionDate: '2026-11-12',
        reason: 'Lluvia',
        makeupUntil: '2026-12-12',
      },
      { appUrl },
    );
    expect(cancelled.text).toContain('12/12/2026');
  });

  it('invalid payload or unknown template → EmailPayloadError with field names only', async () => {
    const err = await renderEmail(
      'ATTENDANCE_CONFIRMATION',
      { ...attendance, localTime: 'x' },
      { appUrl },
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EmailPayloadError);
    expect((err as EmailPayloadError).fields).toEqual(['localTime']);
    expect((err as Error).message).not.toContain('Mateo');
    await expect(renderEmail('ACCOUNT_WELCOME', {}, { appUrl })).rejects.toBeInstanceOf(
      EmailPayloadError,
    );
    expect(isRenderable('PAYMENT_REMINDER')).toBe(false);
  });

  it('payment overdue (B13): total, each item with its date, phone, no markup from the data', async () => {
    const out = await renderEmail(
      'PAYMENT_OVERDUE',
      {
        guardianFirstName: 'Rosa',
        studentFirstName: 'Mateo',
        studentLastName: '<b>Quispe</b>',
        siteName: 'Lima Centro',
        sitePhone: '964000111',
        totalOverdue: '130.00',
        items: [
          {
            description: 'Mensualidad 01/11/2026 – 30/11/2026 · Sub-10 A',
            dueDate: '2026-11-01',
            amount: '80.00',
          },
          { description: 'Uniforme', dueDate: '2026-11-10', amount: '50.00' },
        ],
      },
      { appUrl },
    );
    expect(out.text).toContain('PAGO PENDIENTE');
    expect(out.text).toContain('Total vencido: S/ 130.00');
    expect(out.text).toContain('venció el 10/11/2026');
    expect(out.text).toContain('964000111');
    expect(out.html).not.toContain('<b>Quispe</b>');
    expect(out.html).toContain('https://asistencia.example.pe/portal');
    await expect(
      renderEmail('PAYMENT_OVERDUE', { guardianFirstName: 'Rosa', items: [] }, { appUrl }),
    ).rejects.toBeInstanceOf(EmailPayloadError);
  });

  it('legal acceptance (B17): documents with version, SHA-256 and links on APP_URL only', async () => {
    const sha = 'a'.repeat(64);
    const p = {
      academyName: 'Academia Demo',
      legalName: 'Academia <b>Demo</b> S.A.C.',
      customerDocument: 'RUC ********086',
      acceptedBy: 'Ana Pérez',
      acceptedAt: '2026-11-22T15:04:05.000Z',
      documents: [
        {
          title: 'Términos y Condiciones del Servicio',
          version: '1.0',
          sha256: sha,
          url: `${appUrl}/api/v1/legal/acceptances/0193a5b2-7c1d-7e2f-8a3b-4c5d6e7f8091/document`,
        },
      ],
    };
    const out = await renderEmail('LEGAL_ACCEPTANCE', p, { appUrl });
    expect(out.html).toContain(sha);
    expect(out.html).toContain('22/11/2026');
    expect(out.html).toContain('href="https://asistencia.example.pe/api/v1/legal/acceptances/');
    expect(out.html).not.toContain('<b>Demo</b>');
    expect(out.text).toContain('Términos y Condiciones del Servicio (versión 1.0)');
    const foreign = { ...p, documents: [{ ...p.documents[0], url: 'https://evil.example/x' }] };
    await expect(renderEmail('LEGAL_ACCEPTANCE', foreign, { appUrl })).rejects.toThrow(
      EmailPayloadError,
    );
  });
});
