import { BRAND } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { renderEmail } from './index.js';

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

const NO_REPLY = 'Por favor, no respondas a este mensaje.';
const REPLY = 'responde a este mensaje: le llegará a la academia.';

/** B21 (decision 45): the footer follows MAIL_REPLY_TO (`canReply` from the dispatcher). */
describe('B21 reply footer', () => {
  it('without a Reply-To (default) keeps "no respondas"', async () => {
    const out = await renderEmail('ATTENDANCE_CONFIRMATION', attendance, { appUrl });
    expect(out.html).toContain(NO_REPLY);
    expect(out.text).toContain(NO_REPLY);
    expect(out.text).not.toContain(REPLY);
  });

  it('with a Reply-To invites to reply, in html and text, and never says "no respondas"', async () => {
    const out = await renderEmail('ATTENDANCE_CONFIRMATION', attendance, {
      appUrl,
      canReply: true,
    });
    expect(out.html).toContain(REPLY);
    expect(out.text).toContain(REPLY);
    expect(out.html).not.toContain(NO_REPLY);
    expect(out.text).not.toContain(NO_REPLY);
  });

  it('B41: in a pool the header and the footer name the academy, never the product', async () => {
    const academyName = 'Los Cracks <Ñ>';
    const out = await renderEmail('ATTENDANCE_CONFIRMATION', attendance, { appUrl, academyName });
    expect(out.text).toContain(`correo automático de ${academyName}.`);
    expect(out.text).not.toContain(BRAND.name);
    expect(out.html).toContain('Los Cracks &lt;Ñ&gt;');
  });

  it('applies to templates that build their own links too (password reset)', async () => {
    const out = await renderEmail(
      'PASSWORD_RESET',
      { firstName: 'Ana', resetUrl: `${appUrl}/restablecer?token=abc`, expiresInMinutes: 30 },
      { appUrl, canReply: true },
    );
    expect(out.text).toContain(REPLY);
  });
});
