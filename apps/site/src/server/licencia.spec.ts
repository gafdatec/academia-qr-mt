import {
  deliveryTokenSha256,
  LICENSE_DELIVERY_VERSION,
  type LicenseDeliveryEntry,
  sealLicense,
} from '@alq/shared';
import { describe, expect, it, vi } from 'vitest';
import { handleLicenseDelivery, type LicenseDeliveryEnv } from './licencia';

/** Delivery token used only in this test (43 base64url chars). */
const TOKEN = 'dGVzdC1kZWxpdmVyeS10b2tlbi1vZi1sb3MtYW5kZXM';
const OTHER = 'b3RyYS1jb3NhLXF1ZS1uby1lcy1lbC10b2tlbi1yZWFs';
const LICENSE_ID = '0193c0de-1a2b-7c3d-8e4f-5a6b7c8d9e01';
const NOW = new Date('2026-12-02T10:00:00Z');

async function entryFor(instanceId = 'los-andes'): Promise<LicenseDeliveryEntry> {
  return {
    v: LICENSE_DELIVERY_VERSION,
    tokenSha256: await deliveryTokenSha256(TOKEN),
    envelope: await sealLicense({
      license: `ALQL1.${'a'.repeat(40)}.${'b'.repeat(86)}`,
      deliveryToken: TOKEN,
      instanceId,
      licenseId: LICENSE_ID,
      issuedAt: '2026-12-01T15:00:00.000Z',
    }),
  };
}

async function setup(entries: Record<string, string> = {}) {
  const store = new Map(Object.entries(entries));
  const kv = {
    store,
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    put: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
  };
  const env: LicenseDeliveryEnv = { LICENSE_KV: kv };
  return { kv, env };
}

function req(
  method: string,
  {
    instance = 'los-andes',
    token = TOKEN,
    headers = {},
    body,
  }: {
    instance?: string;
    token?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {},
) {
  return new Request(`https://acadexy.app/api/licencia?instance=${encodeURIComponent(instance)}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...headers },
    body,
  });
}
const ackReq = (ack: unknown, extra: Record<string, string> = {}) =>
  req('POST', {
    headers: { 'Content-Type': 'application/json', ...extra },
    body: JSON.stringify(ack),
  });

describe('GET/POST /api/licencia (B32)', () => {
  it('returns the sealed envelope of the installation, no-store, without CORS', async () => {
    const entry = await entryFor();
    const { env } = await setup({ 'license:los-andes': JSON.stringify(entry) });
    const res = await handleLicenseDelivery(req('GET'), env, NOW);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(await res.json()).toEqual({ ok: true, envelope: entry.envelope });
  });

  it('refuses a wrong token, a browser page, a bad instance and unknown methods', async () => {
    const { env } = await setup({ 'license:los-andes': JSON.stringify(await entryFor()) });
    expect((await handleLicenseDelivery(req('GET', { token: OTHER }), env)).status).toBe(401);
    expect((await handleLicenseDelivery(req('GET', { token: 'x' }), env)).status).toBe(401);
    const noAuth = new Request('https://acadexy.app/api/licencia?instance=los-andes');
    expect((await handleLicenseDelivery(noAuth, env)).status).toBe(401);
    const browser = req('GET', { headers: { Origin: 'https://evil.example' } });
    expect((await handleLicenseDelivery(browser, env)).status).toBe(403);
    expect((await handleLicenseDelivery(req('GET', { instance: 'Bad_Id' }), env)).status).toBe(400);
    expect((await handleLicenseDelivery(req('DELETE'), env)).status).toBe(405);
  });

  it('answers 404 when nothing was published, or when not configured', async () => {
    const { env } = await setup();
    expect((await handleLicenseDelivery(req('GET'), env)).status).toBe(404);
    expect((await handleLicenseDelivery(req('GET'), {})).status).toBe(404);
  });

  it('never serves an envelope sealed for another installation under this key', async () => {
    const { env } = await setup({ 'license:los-andes': JSON.stringify(await entryFor('otra')) });
    expect((await handleLicenseDelivery(req('GET'), env)).status).toBe(404);
  });

  it('stores the answer once for the panel and only for the license in KV', async () => {
    const { kv, env } = await setup({ 'license:los-andes': JSON.stringify(await entryFor()) });
    const ok = { licenseId: LICENSE_ID, result: 'ACTIVATED', code: null };
    const first = await handleLicenseDelivery(ackReq(ok), env, NOW);
    expect([first.status, await first.json()]).toEqual([200, { ok: true, stored: true }]);
    expect(JSON.parse(kv.store.get('license-ack:los-andes') ?? '')).toEqual({
      v: LICENSE_DELIVERY_VERSION,
      ...ok,
      at: NOW.toISOString(),
    });
    const again = await handleLicenseDelivery(ackReq(ok), env, NOW);
    expect(await again.json()).toEqual({ ok: true, stored: false });
    expect(kv.put).toHaveBeenCalledTimes(1);
    const old = await handleLicenseDelivery(
      ackReq({ ...ok, licenseId: '0193c0de-1a2b-7c3d-8e4f-5a6b7c8d9e00' }),
      env,
    );
    expect(old.status).toBe(409);
  });

  it('refuses malformed answers', async () => {
    const { env } = await setup({ 'license:los-andes': JSON.stringify(await entryFor()) });
    const bad = [
      { licenseId: LICENSE_ID, result: 'REJECTED', code: null },
      { licenseId: LICENSE_ID, result: 'ACTIVATED', code: null, extra: 1 },
      { licenseId: LICENSE_ID, result: 'MAYBE', code: null },
    ];
    for (const b of bad) expect((await handleLicenseDelivery(ackReq(b), env)).status).toBe(400);
    const text = req('POST', { headers: { 'Content-Type': 'text/plain' }, body: '{}' });
    expect((await handleLicenseDelivery(text, env)).status).toBe(415);
    const big = req('POST', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ x: 'y'.repeat(2_000) }),
    });
    expect((await handleLicenseDelivery(big, env)).status).toBe(413);
    const unauth = req('POST', {
      token: OTHER,
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect((await handleLicenseDelivery(unauth, env)).status).toBe(401);
  });

  it('answers 503 when KV fails', async () => {
    const env: LicenseDeliveryEnv = {
      LICENSE_KV: {
        get: async () => Promise.reject(new Error('kv down')),
        put: async () => undefined,
      },
    };
    expect((await handleLicenseDelivery(req('GET'), env)).status).toBe(503);
  });
});
