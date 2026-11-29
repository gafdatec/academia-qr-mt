import { describe, expect, it } from 'vitest';
import { parseLicense, verifyLicenseSignature } from './license.js';
import {
  deliveryTokenSha256,
  LICENSE_DELIVERY_VERSION,
  LicenseAckRecordSchema,
  LicenseAckSchema,
  type LicenseDeliveryEntry,
  LicenseDeliveryError,
  licenseAckKvKey,
  licenseDeliveryKvKey,
  openLicense,
  parseLicenseDeliveryEntry,
  sealLicense,
} from './license-delivery.js';

/**
 * B32 · sample sealed by the Panel Acadexy (`@acp/contracts` fixtures/license-delivery/sample.json,
 * TEST ONLY: fixed delivery token and IV). The license inside is the golden token printed by
 * `scripts/license/issue-license.mjs` with a THROWAWAY key (only its public half is here).
 */
const SAMPLE: { deliveryToken: string; license: string; entry: LicenseDeliveryEntry } = {
  deliveryToken: 'TESTONLY-delivery-token-0000000000000000000',
  license:
    'ALQL1.eyJ2IjoxLCJsaWNlbnNlSWQiOiIwMTkzYzBkZS0xYTJiLTdjM2QtOGU0Zi01YTZiN2M4ZDllMDEiLCJpbnN0YW5jZUlkIjoiYWNhZGVtaWEtbG9zLWFuZGVzIiwiYWNhZGVteU5hbWUiOiJBY2FkZW1pYSBEZXBvcnRpdmEgTG9zIEFuZGVzIiwicGxhbiI6IkJBU0lDIiwic3R1ZGVudExpbWl0Ijo4MCwicGVyaW9kIjoiTU9OVEhMWSIsInN0YXJ0c0F0IjoiMjAyNi0xMi0wMSIsInBhaWRVbnRpbCI6IjIwMjYtMTItMzEiLCJncmFjZURheXMiOjcsImlzc3VlZEF0IjoiMjAyNi0xMS0yOVQxNTozMDowMC4wMDBaIiwiY3VzdG9tZXJEb2N1bWVudCI6eyJ0eXBlIjoiRE5JIiwibnVtYmVyIjoiOTkwMDAwMDIifX0.zlD7xwOAGCrtt3AlMJoE7xBgq3P7AUNX0QqRy2nMu5PbEEQn40YaojwAG92C5HsoU2qkq7uspY2pYe4woKZADA',
  entry: {
    v: 'acadexy.license-delivery/1',
    tokenSha256: '7431c1f4026835c08f40f6ce2858358b216d0ec8629e4ddc69f1b5b90f489297',
    envelope: {
      v: 'acadexy.license-delivery/1',
      instanceId: 'academia-los-andes',
      licenseId: '0193c0de-1a2b-7c3d-8e4f-5a6b7c8d9e01',
      issuedAt: '2026-11-29T15:30:00.000Z',
      iv: 'AQIDBAUGBwgJCgsM',
      ct: 'v_q2mEneNm1Ro7Nx2ofWOMN2sw6hHoVJqyouurKLvKyGMZhDtVO_ueJf5izwpQY59DoZ9DFzFP3aFsMWzO6mwpwZAPeiyaixAJeE8Zs2c8MvvDDXcsmXRYqRW79a5r63O3pHo_nzYlUaHRu0F204AcNk3qFWi9pQDd4V2hCr5Psd2kkvlrG-xbH0_EF-IREpUdRAxltZDs3Aw7WNe0qaqOSg5tjxqmHScsLNOyhncVwQoKRS_CqgHNbbVFfnaKoCTsda0-L3hwqZkSLfYrJSZ8zaOiSKwIl1vM8f8xy14n3ACLOVP8EkU9pFJT3-NN3aLS636zl35PtbUMwBSJWbr10yyWILhnAFwwk7CDcGtU0hZy23K5qLOsicfLZokHoQLBPSrOTZPMXvKb5OOEpm0b4VRYCMA0xL7-bVbTaH0iRZtNLIXH1XhZf3yXluEdhDErlz2qnSvV4NPwJe8yC75-LdlAmDF5QYUEif9fR-a50Lngj4m79AVbFgsE-2KGWTotb-x1mUwnOadtEARc68T1YR1Co7vSOWBssHDA-M9Mejuiq4FJgD1RRs3OViXr5FeghOR4ZB-KBZ-PEbKsWz2MVAFreDD9xTsQMAo_uC92sv2eQh_4l7rC0lCbGAPvYzDEEiVtdIOzRJofuqqx4vEUZsyyr_mbpIV_GwY5jY6tmjGnQ6Ioxd4JYv3UDAx4te1sTm-JXBpNg6nhAy9tApVW1HGk4hVGATaW-n-6yH9oSFwRO6tV7EkA',
    },
  },
};
const PUBLIC_KEY = 'uj9elzpedyTip9Ji-IkyA6T1wfPKIIOB6HM6fx06djM';

describe('acadexy.license-delivery/1 (B32, contract 1.3.0 of the panel)', () => {
  it('opens the panel sample to the exact ALQL1 token, signed by Gafda key', async () => {
    const entry = parseLicenseDeliveryEntry(JSON.stringify(SAMPLE.entry));
    expect(entry?.v).toBe(LICENSE_DELIVERY_VERSION);
    if (!entry) return;
    expect(entry.tokenSha256).toBe(await deliveryTokenSha256(SAMPLE.deliveryToken));
    const token = await openLicense(entry.envelope, SAMPLE.deliveryToken);
    expect(token).toBe(SAMPLE.license);
    const parsed = parseLicense(token);
    expect(parsed && (await verifyLicenseSignature(parsed, PUBLIC_KEY))).toBe(true);
  });

  it('refuses another token, another installation and a tampered envelope', async () => {
    const e = SAMPLE.entry.envelope;
    const reason = (env: typeof e, token: string = SAMPLE.deliveryToken) =>
      openLicense(env, token).then(
        () => 'opened',
        (err: unknown) => (err instanceof LicenseDeliveryError ? err.reason : 'other'),
      );
    expect(await reason(e, 'Z'.repeat(43))).toBe('DECRYPT');
    expect(await reason({ ...e, instanceId: 'otra-academia' })).toBe('DECRYPT');
    expect(await reason({ ...e, ct: `A${e.ct.slice(1)}` })).toBe('DECRYPT');
    expect(await reason(e, 'corto')).toBe('TOKEN');
  });

  it('round-trips a fresh seal (random IV)', async () => {
    const e = SAMPLE.entry.envelope;
    const fresh = await sealLicense({
      license: SAMPLE.license,
      deliveryToken: SAMPLE.deliveryToken,
      instanceId: e.instanceId,
      licenseId: e.licenseId,
      issuedAt: e.issuedAt,
    });
    expect(fresh.iv).not.toBe(e.iv);
    expect(await openLicense(fresh, SAMPLE.deliveryToken)).toBe(SAMPLE.license);
  });

  it('validates acks strictly (code only when REJECTED, never free text)', () => {
    const id = SAMPLE.entry.envelope.licenseId;
    expect(
      LicenseAckSchema.safeParse({ licenseId: id, result: 'ACTIVATED', code: null }).success,
    ).toBe(true);
    expect(
      LicenseAckSchema.safeParse({ licenseId: id, result: 'REJECTED', code: 'LICENSE_OUTDATED' })
        .success,
    ).toBe(true);
    expect(
      LicenseAckSchema.safeParse({ licenseId: id, result: 'REJECTED', code: null }).success,
    ).toBe(false);
    expect(
      LicenseAckSchema.safeParse({ licenseId: id, result: 'REJECTED', code: 'x y' }).success,
    ).toBe(false);
    expect(
      LicenseAckRecordSchema.safeParse({
        v: LICENSE_DELIVERY_VERSION,
        licenseId: id,
        result: 'UNCHANGED',
        code: null,
        at: '2026-12-01T00:00:00.000Z',
      }).success,
    ).toBe(true);
    expect(licenseDeliveryKvKey('los-andes')).toBe('license:los-andes');
    expect(licenseAckKvKey('los-andes')).toBe('license-ack:los-andes');
  });
});
