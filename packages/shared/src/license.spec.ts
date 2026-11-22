import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  formatLicense,
  type LicensePayload,
  licenseSigningMessage,
  parseLicense,
  verifyLicenseSignature,
} from './license.js';

const keys = generateKeyPairSync('ed25519');
const publicKey = keys.publicKey.export({ format: 'jwk' }).x ?? '';
const other = generateKeyPairSync('ed25519').publicKey.export({ format: 'jwk' }).x ?? '';

const payload: LicensePayload = {
  v: 1,
  licenseId: '0193a5b2-7c1d-7e2f-8a3b-4c5d6e7f8091',
  instanceId: 'academia-demo',
  academyName: 'Academia Demo',
  plan: 'BASIC',
  studentLimit: 80,
  period: 'MONTHLY',
  startsAt: '2026-11-22',
  paidUntil: '2026-12-22',
  graceDays: 7,
  issuedAt: '2026-11-22T15:00:00.000Z',
  customerDocument: { type: 'RUC', number: '20612538086' },
};

/** Changes one character of R (first half of the signature): never a no-op, unlike the last chars. */
function tamperSignature(token: string): string {
  const i = token.lastIndexOf('.') + 10;
  return `${token.slice(0, i)}${token[i] === 'A' ? 'B' : 'A'}${token.slice(i + 1)}`;
}

function issue(p: object): string {
  const message = licenseSigningMessage(p as LicensePayload);
  const sig = sign(null, Buffer.from(message), keys.privateKey).toString('base64url');
  return formatLicense(p as LicensePayload, sig);
}

describe('signed license ALQL1', () => {
  it('round-trips and verifies with the public key', async () => {
    const token = issue(payload);
    expect(token).toMatch(/^ALQL1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{86}$/);
    const parsed = parseLicense(`  ${token}\n`);
    expect(parsed?.payload).toEqual(payload);
    expect(parsed && (await verifyLicenseSignature(parsed, publicKey))).toBe(true);
  });

  it('rejects another key, a tampered payload and a tampered signature', async () => {
    const token = issue(payload);
    const parsed = parseLicense(token);
    expect(parsed && (await verifyLicenseSignature(parsed, other))).toBe(false);
    const [prefix, , sig] = token.split('.');
    const forged = `${prefix}.${licenseSigningMessage({ ...payload, studentLimit: null }).split('.')[1]}.${sig}`;
    const tampered = parseLicense(forged);
    expect(tampered).not.toBeNull();
    expect(tampered && (await verifyLicenseSignature(tampered, publicKey))).toBe(false);
    const badSig = parseLicense(tamperSignature(token));
    expect(badSig && (await verifyLicenseSignature(badSig, publicKey))).toBe(false);
    expect(parsed && (await verifyLicenseSignature(parsed, 'not-a-key'))).toBe(false);
  });

  it.each([
    ['empty', ''],
    ['QR token', 'ALQR1.abc.1.def'],
    ['wrong prefix', `ALQL2.eyJ2IjoxfQ.${'A'.repeat(86)}`],
    [
      'payload not JSON',
      `ALQL1.${Buffer.from('hola').toString('base64url')}AAAAAAAAAAAAAAAAAAAA.${'A'.repeat(86)}`,
    ],
  ])('parse returns null for %s', (_label, text) => {
    expect(parseLicense(text)).toBeNull();
  });

  it('rejects payloads that break the schema (unknown keys, bad plan, dates reversed)', () => {
    expect(parseLicense(issue({ ...payload, extra: true }))).toBeNull();
    expect(parseLicense(issue({ ...payload, plan: 'GOLD' }))).toBeNull();
    expect(parseLicense(issue({ ...payload, graceDays: 31 }))).toBeNull();
    expect(parseLicense(issue({ ...payload, paidUntil: '2026-11-01' }))).toBeNull();
    expect(parseLicense(issue({ ...payload, instanceId: 'Bad Id' }))).toBeNull();
    expect(
      parseLicense(issue({ ...payload, studentLimit: null }))?.payload.studentLimit,
    ).toBeNull();
  });
});
