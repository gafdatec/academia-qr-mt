import { ExpressAdapter } from '@nestjs/platform-express';
import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { clientIpFromHeader } from './client-ip.js';

function app() {
  // express is not a direct dependency: take the instance Nest's adapter creates
  const a = new ExpressAdapter().getInstance<Express>();
  a.use(clientIpFromHeader('x-real-ip'));
  a.set('trust proxy', 1);
  a.get('/ip', (req, res) => {
    res.json({ ip: req.ip });
  });
  return a;
}

describe('clientIpFromHeader (B14, Railway X-Real-IP)', () => {
  it('uses the edge header and ignores any X-Forwarded-For chain sent by the client', async () => {
    const res = await request(app())
      .get('/ip')
      .set('x-real-ip', '190.42.10.7')
      .set('x-forwarded-for', '6.6.6.6, 7.7.7.7');
    expect(res.body.ip).toBe('190.42.10.7');
  });

  it('accepts IPv6 and falls back to the peer when the header is missing or not an IP', async () => {
    expect((await request(app()).get('/ip').set('x-real-ip', '2800:200::1')).body.ip).toBe(
      '2800:200::1',
    );
    for (const bad of [undefined, 'not-an-ip', '1.2.3.4, 5.6.7.8', '']) {
      const req = request(app()).get('/ip').set('x-forwarded-for', '6.6.6.6');
      if (bad !== undefined) req.set('x-real-ip', bad);
      const res = await req;
      expect(res.body.ip, String(bad)).not.toBe('6.6.6.6');
      expect(res.body.ip).toMatch(/127\.0\.0\.1|::1/);
    }
  });
});
