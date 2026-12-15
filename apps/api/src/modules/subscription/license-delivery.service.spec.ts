import { sealLicense } from '@alq/shared';
import { describe, expect, it, vi } from 'vitest';
import { AppException } from '../../common/errors/app.exception.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import type { DeploymentAcademy } from '../../infra/prisma/deployment-academy.service.js';
import type { LicenseActivationService } from './license-activation.service.js';
import { type LicenseDeliveryFetcher, LicenseDeliveryService } from './license-delivery.service.js';

/** Sealed by the Panel Acadexy test suite (TEST ONLY delivery token, throwaway license key). */
const DELIVERY_TOKEN = 'TESTONLY-delivery-token-0000000000000000000';
const LICENSE =
  'ALQL1.eyJ2IjoxLCJsaWNlbnNlSWQiOiIwMTkzYzBkZS0xYTJiLTdjM2QtOGU0Zi01YTZiN2M4ZDllMDEiLCJpbnN0YW5jZUlkIjoiYWNhZGVtaWEtbG9zLWFuZGVzIiwiYWNhZGVteU5hbWUiOiJBY2FkZW1pYSBEZXBvcnRpdmEgTG9zIEFuZGVzIiwicGxhbiI6IkJBU0lDIiwic3R1ZGVudExpbWl0Ijo4MCwicGVyaW9kIjoiTU9OVEhMWSIsInN0YXJ0c0F0IjoiMjAyNi0xMi0wMSIsInBhaWRVbnRpbCI6IjIwMjYtMTItMzEiLCJncmFjZURheXMiOjcsImlzc3VlZEF0IjoiMjAyNi0xMS0yOVQxNTozMDowMC4wMDBaIiwiY3VzdG9tZXJEb2N1bWVudCI6eyJ0eXBlIjoiRE5JIiwibnVtYmVyIjoiOTkwMDAwMDIifX0.zlD7xwOAGCrtt3AlMJoE7xBgq3P7AUNX0QqRy2nMu5PbEEQn40YaojwAG92C5HsoU2qkq7uspY2pYe4woKZADA';
const ENVELOPE = {
  v: 'acadexy.license-delivery/1',
  instanceId: 'academia-los-andes',
  licenseId: '0193c0de-1a2b-7c3d-8e4f-5a6b7c8d9e01',
  issuedAt: '2026-11-29T15:30:00.000Z',
  iv: 'AQIDBAUGBwgJCgsM',
  ct: 'v_q2mEneNm1Ro7Nx2ofWOMN2sw6hHoVJqyouurKLvKyGMZhDtVO_ueJf5izwpQY59DoZ9DFzFP3aFsMWzO6mwpwZAPeiyaixAJeE8Zs2c8MvvDDXcsmXRYqRW79a5r63O3pHo_nzYlUaHRu0F204AcNk3qFWi9pQDd4V2hCr5Psd2kkvlrG-xbH0_EF-IREpUdRAxltZDs3Aw7WNe0qaqOSg5tjxqmHScsLNOyhncVwQoKRS_CqgHNbbVFfnaKoCTsda0-L3hwqZkSLfYrJSZ8zaOiSKwIl1vM8f8xy14n3ACLOVP8EkU9pFJT3-NN3aLS636zl35PtbUMwBSJWbr10yyWILhnAFwwk7CDcGtU0hZy23K5qLOsicfLZokHoQLBPSrOTZPMXvKb5OOEpm0b4VRYCMA0xL7-bVbTaH0iRZtNLIXH1XhZf3yXluEdhDErlz2qnSvV4NPwJe8yC75-LdlAmDF5QYUEif9fR-a50Lngj4m79AVbFgsE-2KGWTotb-x1mUwnOadtEARc68T1YR1Co7vSOWBssHDA-M9Mejuiq4FJgD1RRs3OViXr5FeghOR4ZB-KBZ-PEbKsWz2MVAFreDD9xTsQMAo_uC92sv2eQh_4l7rC0lCbGAPvYzDEEiVtdIOzRJofuqqx4vEUZsyyr_mbpIV_GwY5jY6tmjGnQ6Ioxd4JYv3UDAx4te1sTm-JXBpNg6nhAy9tApVW1HGk4hVGATaW-n-6yH9oSFwRO6tV7EkA',
};
const INSTANCE = ENVELOPE.instanceId;
const URL_BASE = 'https://acadexy.app/api/licencia';

const config = (over: Partial<AppConfig> = {}) =>
  ({
    NODE_ENV: 'test',
    INSTANCE_ID: INSTANCE,
    LICENSE_DELIVERY_TOKEN: DELIVERY_TOKEN,
    LICENSE_DELIVERY_URL: URL_BASE,
    ...over,
  }) as AppConfig;

function setup(
  get: () => Promise<{ status: number; body: string }>,
  activate: LicenseActivationService['activateFromSystem'] = async () => ({
    result: 'ACTIVATED',
    licenseId: ENVELOPE.licenseId,
  }),
  over: Partial<AppConfig> = {},
) {
  const calls: { url: string; method: string; token: string; body?: string }[] = [];
  const fetcher: LicenseDeliveryFetcher = async (url, request) => {
    calls.push({ url, ...request });
    return request.method === 'GET' ? get() : { status: 200, body: '{"ok":true}' };
  };
  const activation = { activateFromSystem: vi.fn(activate) } as unknown as LicenseActivationService;
  const deployment = { run: <T>(fn: () => Promise<T>) => fn() } as unknown as DeploymentAcademy;
  const service = new LicenseDeliveryService(activation, config(over), fetcher, deployment);
  const acks = () =>
    calls.filter((c) => c.method === 'POST').map((c) => JSON.parse(c.body ?? '{}'));
  return { service, calls, activation, acks };
}
const site = (envelope: unknown) => async () => ({
  status: 200,
  body: JSON.stringify({ ok: true, envelope }),
});

describe('B32 · LicenseDeliveryService', () => {
  it('does nothing without LICENSE_DELIVERY_TOKEN', async () => {
    const t = setup(site(ENVELOPE), undefined, { LICENSE_DELIVERY_TOKEN: undefined });
    expect((await t.service.check()).result).toBe('DISABLED');
    expect(t.calls).toHaveLength(0);
  });

  it('pulls with the Bearer token, activates like LICENSE_TOKEN and acknowledges', async () => {
    const t = setup(site(ENVELOPE));
    expect(await t.service.check()).toEqual({
      result: 'ACTIVATED',
      licenseId: ENVELOPE.licenseId,
      code: null,
      acknowledged: true,
    });
    expect(t.calls[0]).toMatchObject({
      url: `${URL_BASE}?instance=${INSTANCE}`,
      method: 'GET',
      token: DELIVERY_TOKEN,
    });
    expect(t.activation.activateFromSystem).toHaveBeenCalledWith(LICENSE, 'DELIVERY');
    expect(t.acks()).toEqual([{ licenseId: ENVELOPE.licenseId, result: 'ACTIVATED', code: null }]);
  });

  it('reports an already active license as UNCHANGED', async () => {
    const t = setup(site(ENVELOPE), async () => ({
      result: 'UNCHANGED',
      licenseId: ENVELOPE.licenseId,
    }));
    expect((await t.service.check()).result).toBe('UNCHANGED');
    expect(t.acks()[0]).toMatchObject({ result: 'UNCHANGED', code: null });
  });

  it('tells the panel why a license was refused (error code only)', async () => {
    const t = setup(site(ENVELOPE), async () => {
      throw new AppException(409, 'LICENSE_CUSTOMER_MISMATCH');
    });
    expect(await t.service.check()).toMatchObject({
      result: 'REJECTED',
      code: 'LICENSE_CUSTOMER_MISMATCH',
      acknowledged: true,
    });
    expect(t.acks()).toEqual([
      { licenseId: ENVELOPE.licenseId, result: 'REJECTED', code: 'LICENSE_CUSTOMER_MISMATCH' },
    ]);
  });

  it('NONE, UNAVAILABLE and INVALID never activate nor acknowledge', async () => {
    const cases: [() => Promise<{ status: number; body: string }>, string][] = [
      [async () => ({ status: 404, body: '{}' }), 'NONE'],
      [async () => ({ status: 503, body: '{}' }), 'UNAVAILABLE'],
      [async () => Promise.reject(new Error('offline')), 'UNAVAILABLE'],
      [async () => ({ status: 401, body: '{}' }), 'INVALID'],
      [async () => ({ status: 200, body: '<html>' }), 'INVALID'],
      [site({ ...ENVELOPE, instanceId: 'otra-academia' }), 'INVALID'],
      [site({ ...ENVELOPE, extra: 1 }), 'INVALID'],
    ];
    for (const [get, expected] of cases) {
      const t = setup(get);
      expect((await t.service.check()).result).toBe(expected);
      expect(t.activation.activateFromSystem).not.toHaveBeenCalled();
      expect(t.acks()).toHaveLength(0);
    }
  });

  it('an envelope this token cannot open is refused as DELIVERY_UNREADABLE', async () => {
    const t = setup(site({ ...ENVELOPE, ct: `A${ENVELOPE.ct.slice(1)}` }));
    expect(await t.service.check()).toMatchObject({
      result: 'REJECTED',
      code: 'DELIVERY_UNREADABLE',
    });
    expect(t.activation.activateFromSystem).not.toHaveBeenCalled();
  });

  it('an envelope naming another license id than the one inside is refused', async () => {
    const other = await sealLicense({
      license: LICENSE,
      deliveryToken: DELIVERY_TOKEN,
      instanceId: INSTANCE,
      licenseId: '0193c0de-1a2b-7c3d-8e4f-5a6b7c8d9eff',
      issuedAt: ENVELOPE.issuedAt,
    });
    const t = setup(site(other));
    expect(await t.service.check()).toMatchObject({ result: 'REJECTED', code: 'LICENSE_INVALID' });
    expect(t.activation.activateFromSystem).not.toHaveBeenCalled();
  });
});
