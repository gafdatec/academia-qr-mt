import { describe, expect, it } from 'vitest';
import { hostTarget, isServicePath } from './host';

const BASE = 'acadexy.app';

describe('F40 · academy of a host', () => {
  it('one label under the base host is the academy', () => {
    expect(hostTarget('los-andes.acadexy.app', BASE)).toEqual({
      kind: 'academy',
      slug: 'los-andes',
    });
    expect(hostTarget('LOS-Andes.Acadexy.app', BASE)).toEqual({
      kind: 'academy',
      slug: 'los-andes',
    });
    expect(hostTarget('andes.localhost:3000', 'localhost:3000')).toEqual({
      kind: 'academy',
      slug: 'andes',
    });
  });

  it('everything else is nobody: base, reserved, nested, look-alike, another port', () => {
    for (const host of [
      null,
      '',
      'acadexy.app',
      '.acadexy.app',
      'www.acadexy.app',
      'registro.acadexy.app',
      'a.b.acadexy.app',
      'andes.acadexy.app.evil.example',
      'andes.evilacadexy.app',
      'andes.acadexy.app:8080',
      'andes.acadexy.app, otra.acadexy.app',
      'xn--andes.acadexy.app',
      'ab_c.acadexy.app',
    ]) {
      expect([host, hostTarget(host, BASE).kind]).toEqual([host, 'unknown']);
    }
    expect(hostTarget('app.acadexy.app', BASE).kind).toBe('service');
  });

  it('the service host only opens the two trial routes', () => {
    expect(isServicePath('/api/v1/trial-signups')).toBe(true);
    expect(isServicePath('/api/v1/trial-signups/confirm')).toBe(true);
    const academy = '/api/v1/provisioning/academies/0193a6f2-1c2d-7e3f-8a4b-5c6d7e8f9a0b';
    for (const path of ['/api/v1/provisioning/academies', academy, `${academy}/state`]) {
      expect(isServicePath(path), path).toBe(true);
    }
    for (const path of [
      '/',
      '/api/v1/provisioning',
      '/api/v1/provisioning/academies/all',
      `${academy}/students`,
      `${academy}/state/../../../../auth/login`,
      '/api/v1/trial-signups/',
      '/api/v1/trial-signups/../auth/login',
      '/api/v1/cron/billing',
      '/x/api/v1/trial-signups',
    ]) {
      expect(isServicePath(path), path).toBe(false);
    }
  });
});
