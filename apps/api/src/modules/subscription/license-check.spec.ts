import { generateKeyPairSync, sign } from 'node:crypto';
import { formatLicense, type LicensePayload, licenseSigningMessage } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { assertNotOutdated, assertSameCustomer, checkLicense } from './license-check.js';

const keys = generateKeyPairSync('ed25519');
const publicKey = keys.publicKey.export({ format: 'jwk' }).x ?? '';
const payload: LicensePayload = {
  v: 1,
  licenseId: '0193a5b2-7c1d-7e2f-8a3b-4c5d6e7f8091',
  instanceId: 'academia-demo',
  academyName: 'Academia Demo',
  plan: 'STANDARD',
  studentLimit: 250,
  period: 'ANNUAL',
  startsAt: '2026-11-22',
  paidUntil: '2027-11-21',
  graceDays: 7,
  issuedAt: '2026-11-22T15:00:00.000Z',
  customerDocument: { type: 'DNI', number: '12345678' },
};
const token = (p: LicensePayload = payload) =>
  formatLicense(
    p,
    sign(null, Buffer.from(licenseSigningMessage(p)), keys.privateKey).toString('base64url'),
  );
const codeOf = async (fn: () => unknown) => {
  try {
    await fn();
  } catch (error) {
    return (error as { code?: string; getStatus?: () => number }).code;
  }
  return 'OK';
};

describe('license checks (B17, decision 36)', () => {
  it('accepts a license signed by GafdaTec for this installation', async () => {
    const p = await checkLicense(token(), { publicKey, instanceId: 'academia-demo' });
    expect(p).toEqual(payload);
  });

  it('refuses in order: not configured, malformed / unsigned, another installation', async () => {
    expect(
      await codeOf(() => checkLicense(token(), { publicKey: undefined, instanceId: 'x' })),
    ).toBe('LICENSE_NOT_CONFIGURED');
    const other = generateKeyPairSync('ed25519').publicKey.export({ format: 'jwk' }).x ?? '';
    for (const [t, k] of [
      ['ALQL1.nope', publicKey],
      [token(), other],
    ] as const) {
      expect(
        await codeOf(() => checkLicense(t, { publicKey: k, instanceId: 'academia-demo' })),
      ).toBe('LICENSE_INVALID');
    }
    expect(await codeOf(() => checkLicense(token(), { publicKey, instanceId: 'otra' }))).toBe(
      'LICENSE_INSTANCE_MISMATCH',
    );
  });

  it('anti-rollback: older issuedAt refused, same or newer accepted', async () => {
    expect(await codeOf(() => assertNotOutdated(payload, '2026-11-22T15:00:01.000Z'))).toBe(
      'LICENSE_OUTDATED',
    );
    expect(await codeOf(() => assertNotOutdated(payload, payload.issuedAt))).toBe('OK');
    expect(await codeOf(() => assertNotOutdated(payload, null))).toBe('OK');
  });

  it('the license must name the document of the academy profile', async () => {
    expect(await codeOf(() => assertSameCustomer(payload, null))).toBe('ACADEMY_PROFILE_REQUIRED');
    const ruc = { documentType: 'RUC', documentNumber: '10123456789' };
    expect(await codeOf(() => assertSameCustomer(payload, ruc))).toBe('LICENSE_CUSTOMER_MISMATCH');
    const dni = { documentType: 'DNI', documentNumber: '12345678' };
    expect(await codeOf(() => assertSameCustomer(payload, dni))).toBe('OK');
  });
});
