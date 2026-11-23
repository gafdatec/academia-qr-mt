import { describe, expect, it } from 'vitest';
import { EmailPayloadError, renderEmail } from './index.js';

const appUrl = 'https://asistencia.example.pe';

describe('B19 · retention notice to the SYSTEM_ADMIN', () => {
  const p = {
    firstName: 'Lucía',
    academyName: 'Academia Demo',
    students: 3,
    anonymizeOn: '2026-12-23',
    studentYears: 2,
    paymentYears: 5,
  };

  it('count, date, periods and a link to the students screen on APP_URL', async () => {
    const out = await renderEmail('RETENTION_NOTICE', p, { appUrl });
    expect(out.html).toContain('Datos por anonimizar');
    expect(out.text).toContain('3 alumnos que dejaron la academia cumplirán');
    expect(out.text).toContain('El 23/12/2026 se anonimizarán');
    expect(out.text).toContain('durante 5 años (plazo tributario)');
    expect(out.html).toContain('href="https://asistencia.example.pe/admin/alumnos"');
    const single = await renderEmail('RETENTION_NOTICE', { ...p, students: 1 }, { appUrl });
    expect(single.text).toContain('1 alumno que dejó la academia cumplirá');
  });

  it('refuses a bad payload', async () => {
    await expect(
      renderEmail('RETENTION_NOTICE', { ...p, students: 0 }, { appUrl }),
    ).rejects.toThrow(EmailPayloadError);
    await expect(
      renderEmail('RETENTION_NOTICE', { ...p, anonymizeOn: '23/12/2026' }, { appUrl }),
    ).rejects.toThrow(EmailPayloadError);
  });
});
