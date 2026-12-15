import { describe, expect, it } from 'vitest';
import { academySender } from './academy-sender.js';
import { formatSender } from './resend-provider.js';

const config = { MAIL_FROM: 'no-responder@notificaciones.acadexy.app' };
const academy = { slug: 'los-cracks', name: 'Academia "Ñandú"', replyTo: 'hola@cracks.pe' };

describe('B41 · sender of an academy of a pool', () => {
  it('uses the subdomain at the verified domain, the commercial name and its Reply-To', () => {
    const sender = academySender(config, academy);
    expect(sender).toEqual({
      from: { email: 'los-cracks@notificaciones.acadexy.app', name: 'Academia "Ñandú"' },
      replyTo: 'hola@cracks.pe',
    });
    expect(formatSender(sender?.from ?? { email: '', name: '' })).toBe(
      '"Academia \\"Ñandú\\"" <los-cracks@notificaciones.acadexy.app>',
    );
  });

  it('never lets a line break into a header, caps the name and ignores a bad Reply-To', () => {
    const sender = academySender(config, {
      ...academy,
      name: `Cracks\r\nBcc: x@evil.example ${'a'.repeat(200)}`,
      replyTo: 'x@y.pe\r\nBcc: z@evil.example',
    });
    expect(sender?.from.name).toMatch(/^Cracks Bcc: x@evil\.example a+$/);
    expect(sender?.from.name.length).toBe(80);
    expect(sender).not.toHaveProperty('replyTo');
  });

  it('has nothing to build without MAIL_FROM (log provider)', () => {
    expect(academySender({ MAIL_FROM: undefined }, academy)).toBeUndefined();
  });
});
