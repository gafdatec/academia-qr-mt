import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { proxy } from './proxy';

afterEach(() => vi.unstubAllEnvs());

/** Headers the API or the page will receive (how Next passes them on). */
const forwarded = (res: Response, name: string) => res.headers.get(`x-middleware-request-${name}`);

function call(url: string, headers: Record<string, string> = {}, base = 'acadexy.app') {
  vi.stubEnv('NEXT_PUBLIC_POOL_BASE_HOST', base);
  return proxy(new NextRequest(url, { headers: { host: new URL(url).host, ...headers } }));
}

describe('F40 · proxy', () => {
  it('writes the academy of the host and drops the one the browser sent', () => {
    const res = call('https://andes.acadexy.app/api/v1/me', { 'x-academy': 'otra' });
    expect(res.headers.get('x-middleware-next')).toBe('1');
    expect(forwarded(res, 'x-academy')).toBe('andes');
  });

  it('a host without academy reaches no API route', () => {
    for (const url of ['https://acadexy.app/api/v1/me', 'https://www.acadexy.app/api/v1/me']) {
      expect(call(url, { 'x-academy': 'andes' }).status).toBe(404);
    }
    const page = call('https://www.acadexy.app/ingresar', { 'x-academy': 'andes' });
    expect(page.status).toBe(200);
    expect(forwarded(page, 'x-academy')).toBeNull();
    expect(page.headers.get('x-middleware-override-headers')).not.toContain('x-academy');
  });

  it('the service host: trial routes without academy, nothing else', () => {
    const ok = call('https://app.acadexy.app/api/v1/trial-signups', { 'x-academy': 'andes' });
    expect(ok.headers.get('x-middleware-next')).toBe('1');
    expect(forwarded(ok, 'x-academy')).toBeNull();
    for (const path of ['/', '/api/v1/cron/billing', '/ingresar']) {
      expect(call(`https://app.acadexy.app${path}`).status).toBe(404);
    }
  });

  it('the health check needs no academy', () => {
    expect(call('https://healthcheck.railway.app/healthz').headers.get('x-middleware-next')).toBe(
      '1',
    );
  });

  it('dedicated installation: any host, and the header is still dropped', () => {
    const res = call('https://sistema.academia.pe/api/v1/me', { 'x-academy': 'otra' }, '');
    expect(res.headers.get('x-middleware-next')).toBe('1');
    expect(forwarded(res, 'x-academy')).toBeNull();
  });
});
