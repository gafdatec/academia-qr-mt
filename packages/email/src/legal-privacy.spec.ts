import { describe, expect, it } from 'vitest';
import { EmailPayloadError, renderEmail } from './index.js';

const appUrl = 'https://asistencia.example.pe';
const privacyHref = 'href="https://asistencia.example.pe/legal/privacidad"';

describe('B18 · privacy policy emails', () => {
  const p = {
    guardianFirstName: 'Rosa',
    academyName: 'Academia Demo',
    version: '1.1',
    effectiveFrom: '2027-01-10',
    changes: ['Agregamos el plazo de <b>conservación</b>.', 'Nuevo correo de contacto.'],
    privacyUrl: `${appUrl}/legal/privacidad`,
  };

  it('new version: changes listed (escaped), date, link to the policy on APP_URL', async () => {
    const out = await renderEmail('LEGAL_PRIVACY_UPDATE', p, { appUrl });
    expect(out.html).toContain('Actualizamos nuestra política de privacidad');
    expect(out.html).toContain('10/01/2027');
    expect(out.text).toContain('La versión 1.1 rige desde el 10/01/2027');
    expect(out.html).toContain('Nuevo correo de contacto.');
    expect(out.html).not.toContain('<b>conservación</b>');
    expect(out.html).toContain(privacyHref);
    expect(out.text).toContain('Leer la política completa');
  });

  it('refuses a link outside APP_URL and a bad payload', async () => {
    const foreign = { ...p, privacyUrl: 'https://evil.example/legal/privacidad' };
    await expect(renderEmail('LEGAL_PRIVACY_UPDATE', foreign, { appUrl })).rejects.toThrow(
      EmailPayloadError,
    );
    await expect(
      renderEmail('LEGAL_PRIVACY_UPDATE', { ...p, changes: [] }, { appUrl }),
    ).rejects.toThrow(EmailPayloadError);
    await expect(
      renderEmail('LEGAL_PRIVACY_UPDATE', { ...p, version: 'v2' }, { appUrl }),
    ).rejects.toThrow(EmailPayloadError);
  });

  it('family emails link the privacy policy in the footer; staff emails do not', async () => {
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
    const family = await renderEmail('ATTENDANCE_CONFIRMATION', attendance, { appUrl });
    expect(family.html).toContain(privacyHref);
    expect(family.text).toContain('Política de privacidad');
    const reset = await renderEmail(
      'PASSWORD_RESET',
      { firstName: 'Ana', resetUrl: `${appUrl}/restablecer?t=x`, expiresInMinutes: 30 },
      { appUrl },
    );
    expect(reset.html).not.toContain('/legal/privacidad');
  });
});
