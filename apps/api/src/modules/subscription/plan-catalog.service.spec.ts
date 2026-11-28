import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchCatalog, tokenOf } from './plan-catalog.service.js';

afterEach(() => vi.unstubAllGlobals());

/** B30 · download of the site's `GET /api/catalogo` (the signature is checked elsewhere). */
describe('PlanCatalogService · download', () => {
  it('reads the token of the site answer only', () => {
    expect(tokenOf('{"ok":true,"token":"ACAT1.a.b"}')).toBe('ACAT1.a.b');
    expect(tokenOf('{"ok":true,"token":5}')).toBeNull();
    expect(tokenOf('<html>')).toBeNull();
    expect(tokenOf('null')).toBeNull();
  });

  it('asks without redirects and with a timeout; refuses errors and oversized bodies', async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{"token":"x"}'));
    vi.stubGlobal('fetch', f);
    await expect(fetchCatalog('https://acadexy.app/api/catalogo')).resolves.toBe('{"token":"x"}');
    expect(f.mock.calls[0]?.[1]).toMatchObject({ redirect: 'error' });
    expect(f.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('no', { status: 404 })),
    );
    await expect(fetchCatalog('https://x')).rejects.toThrow('HTTP_404');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('x'.repeat(30_000))),
    );
    await expect(fetchCatalog('https://x')).rejects.toThrow('TOO_LARGE');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { headers: { 'content-length': '999999' } })),
    );
    await expect(fetchCatalog('https://x')).rejects.toThrow('TOO_LARGE');
  });
});
