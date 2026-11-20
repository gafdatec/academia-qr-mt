import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiDownload, apiFetch } from './client';
import { ApiError, errorMessage } from './errors';

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

const problem = (status: number, code: string, headers: Record<string, string> = {}) =>
  new Response(
    JSON.stringify({ type: `urn:alq:problem:${code}`, title: code, status, code, requestId: 'r1' }),
    { status, headers: { 'content-type': 'application/problem+json', ...headers } },
  );
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let calls: { url: string; init: RequestInit }[];
function mockFetch(handler: Handler) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return handler(url, init);
    }),
  );
}

beforeEach(() => {
  calls = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('apiFetch', () => {
  it('calls the same-origin API with JSON, cookies and the site header', async () => {
    mockFetch(() => json({ ok: true }));
    await expect(
      apiFetch('/students', { method: 'POST', body: { a: 1 }, siteId: 'site-1' }),
    ).resolves.toEqual({ ok: true });
    const [call] = calls;
    expect(call?.url).toBe('/api/v1/students');
    expect(call?.init).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      body: '{"a":1}',
    });
    expect(call?.init.headers).toMatchObject({
      'content-type': 'application/json',
      'x-site-id': 'site-1',
    });
  });

  it('sends a Blob as raw bytes with its own content type (student photo)', async () => {
    mockFetch(() => new Response(null, { status: 204 }));
    const photo = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' });
    await apiFetch('/students/s1/photo', { method: 'PUT', body: photo });
    const [call] = calls;
    expect(call?.init.body).toBe(photo);
    expect(call?.init.headers).toMatchObject({ 'content-type': 'image/jpeg' });
  });

  it('returns undefined for 204', async () => {
    mockFetch(() => new Response(null, { status: 204 }));
    await expect(apiFetch('/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('turns problem+json into ApiError with code, request id and Retry-After', async () => {
    mockFetch(() => problem(429, 'RATE_LIMITED', { 'retry-after': '125' }));
    const error = await apiFetch('/auth/login', { method: 'POST', body: {} }).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
      requestId: 'r1',
      retryAfterSeconds: 125,
    });
    expect(errorMessage(error)).toBe(
      'Hiciste demasiados intentos. Inténtalo de nuevo en 3 minutos.',
    );
  });

  it('maps non-problem errors and network failures', async () => {
    mockFetch(
      () => new Response('<html>', { status: 502, headers: { 'content-type': 'text/html' } }),
    );
    await expect(apiFetch('/me')).rejects.toMatchObject({
      status: 502,
      code: 'UNEXPECTED_RESPONSE',
    });
    mockFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    await expect(apiFetch('/me')).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('refreshes once on 401 UNAUTHORIZED and retries the request', async () => {
    let meCalls = 0;
    mockFetch((url) => {
      if (url === '/api/v1/auth/refresh') return new Response(null, { status: 204 });
      meCalls += 1;
      return meCalls === 1 ? problem(401, 'UNAUTHORIZED') : json({ id: 'u1' });
    });
    await expect(apiFetch('/me')).resolves.toEqual({ id: 'u1' });
    expect(calls.map((c) => c.url)).toEqual(['/api/v1/me', '/api/v1/auth/refresh', '/api/v1/me']);
  });

  it('shares one refresh between parallel requests', async () => {
    const seen = new Map<string, number>();
    mockFetch(async (url) => {
      if (url === '/api/v1/auth/refresh') {
        await new Promise((r) => setTimeout(r, 10));
        return new Response(null, { status: 204 });
      }
      const n = (seen.get(url) ?? 0) + 1;
      seen.set(url, n);
      return n === 1 ? problem(401, 'UNAUTHORIZED') : json({ url });
    });
    await Promise.all([apiFetch('/a'), apiFetch('/b'), apiFetch('/c')]);
    expect(calls.filter((c) => c.url === '/api/v1/auth/refresh')).toHaveLength(1);
  });

  it('retries once even if the refresh lost a race, then gives up with 401', async () => {
    mockFetch((url) =>
      url === '/api/v1/auth/refresh'
        ? problem(401, 'SESSION_INVALID')
        : problem(401, 'UNAUTHORIZED'),
    );
    await expect(apiFetch('/me')).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    expect(calls).toHaveLength(3);
  });

  it('never refreshes for auth endpoints or other 401 codes', async () => {
    mockFetch(() => problem(401, 'INVALID_CREDENTIALS'));
    await expect(apiFetch('/auth/login', { method: 'POST', body: {} })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    await expect(apiFetch('/me')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(calls.map((c) => c.url)).toEqual(['/api/v1/auth/login', '/api/v1/me']);
  });

  it('rejects absolute or protocol-relative paths', async () => {
    mockFetch(() => json({}));
    await expect(apiFetch('https://evil.example/x')).rejects.toThrow(/relative/);
    await expect(apiFetch('//evil.example/x')).rejects.toThrow(/relative/);
    expect(calls).toHaveLength(0);
  });
});

describe('errorMessage', () => {
  it('never shows raw text for unknown errors', () => {
    expect(errorMessage(new Error('boom'))).toMatch(/inesperado/);
    expect(errorMessage(new ApiError(418, 'BAD_REQUEST'))).toMatch(/Revisa los datos/);
    expect(errorMessage(new ApiError(503, 'SERVICE_UNAVAILABLE'))).toMatch(/no está disponible/);
  });
});

describe('apiDownload', () => {
  it('returns the body as a Blob with the safe name of Content-Disposition', async () => {
    mockFetch(
      () =>
        new Response('a;b', {
          status: 200,
          headers: { 'content-disposition': 'attachment; filename="morosidad-2026-11-11.csv"' },
        }),
    );
    const file = await apiDownload('/reports/overdue?format=csv', 'x.csv', { siteId: 's1' });
    expect(file.filename).toBe('morosidad-2026-11-11.csv');
    expect(await file.blob.text()).toBe('a;b');
    expect(calls[0]?.init).toMatchObject({ method: 'GET', credentials: 'same-origin' });
    expect(calls[0]?.init.headers).toMatchObject({ 'x-site-id': 's1' });
  });

  it('throws ApiError with the problem code (no file)', async () => {
    mockFetch(() => problem(422, 'REPORT_TOO_LARGE'));
    const error = await apiDownload('/reports/students', 'x.csv').catch((e) => e);
    expect(error).toMatchObject({ status: 422, code: 'REPORT_TOO_LARGE' });
  });

  it('refreshes an expired session once, like apiFetch', async () => {
    let n = 0;
    mockFetch((url) => {
      if (url.endsWith('/auth/refresh')) return new Response(null, { status: 204 });
      n += 1;
      return n === 1 ? problem(401, 'UNAUTHORIZED') : new Response('ok', { status: 200 });
    });
    const file = await apiDownload('/reports/overdue?format=csv', 'm.csv');
    expect(file.filename).toBe('m.csv');
    expect(calls.map((c) => c.url)).toEqual([
      '/api/v1/reports/overdue?format=csv',
      '/api/v1/auth/refresh',
      '/api/v1/reports/overdue?format=csv',
    ]);
  });
});
