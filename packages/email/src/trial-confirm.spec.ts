import { describe, expect, it } from 'vitest';
import { headerColor } from './layout.js';
import { renderAcademyAccessEmail, renderEmail, renderTrialConfirmEmail } from './render.js';

const RESET = {
  firstName: 'Ana',
  resetUrl: 'https://andes.acadexy.app/restablecer-contrasena?token=x',
  expiresInMinutes: 30,
};

describe('F41 · trial confirmation email', () => {
  it('carries the product brand, the address and the link; text version too', async () => {
    const { html, text } = await renderTrialConfirmEmail({
      firstName: 'Ana',
      academyName: 'Los <b>Andes</b>',
      academyUrl: 'https://andes.acadexy.app',
      confirmUrl: 'https://acadexy.app/registro/confirmar#abc',
      trialDays: 7,
      expiresInHours: 24,
    });
    expect(html).toContain('Acadexy');
    expect(html).toContain('href="https://acadexy.app/registro/confirmar#abc"');
    expect(html).not.toContain('<b>Andes</b>');
    expect(text).toContain('https://andes.acadexy.app');
    expect(text).toContain('https://acadexy.app/registro/confirmar#abc');
  });
});

describe('PB14 · access of the administrator of an academy created by the Panel', () => {
  it('says the address, the user and the link, with the names escaped', async () => {
    const { html, text } = await renderAcademyAccessEmail({
      firstName: 'Ana',
      academyName: 'Los <b>Andes</b>',
      academyUrl: 'https://andes.acadexy.app',
      passwordUrl: 'https://andes.acadexy.app/restablecer-contrasena?token=abc',
      username: 'ana@example.com',
      expiresInHours: 72,
    });
    expect(html).toContain('href="https://andes.acadexy.app/restablecer-contrasena?token=abc"');
    expect(html).not.toContain('<b>Andes</b>');
    for (const part of ['https://andes.acadexy.app', 'ana@example.com', '72 horas']) {
      expect(text).toContain(part);
    }
  });
});

describe('F40 · color of the academy in the emails', () => {
  const render = (primaryColor?: string | null) =>
    renderEmail('PASSWORD_RESET', RESET, { appUrl: 'https://andes.acadexy.app', primaryColor });

  it('header and button use the palette of the academy', async () => {
    const red = headerColor('#c8102e');
    expect(red).not.toBe(headerColor(null));
    expect((await render('#c8102e')).html.split(red)).toHaveLength(3);
  });

  it('without a color, or with something that is not one, the installation keeps its own', async () => {
    const base = (await render()).html;
    expect((await render(null)).html).toBe(base);
    expect((await render('red;background:url(x)')).html).toBe(base);
  });
});
