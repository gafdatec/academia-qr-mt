import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  base64UrlToBytes,
  base64UrlToUuid,
  bytesToBase64Url,
  formatQrPayload,
  parseQrPayload,
  QR_MAX_LENGTH,
  QrRotateSchema,
  qrSigningMessage,
  uuidToBase64Url,
  verifyQrSignature,
} from './qr.js';

const ID = '0190f3a2-7c41-7d2e-9a0b-3c4d5e6f7a8b';

function keyPair() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const spki = publicKey.export({ format: 'der', type: 'spki' });
  return { privateKey, publicRaw: bytesToBase64Url(new Uint8Array(spki.subarray(-32))) };
}

function signedPayload(id: string, version: number, privateKey = keyPair().privateKey) {
  const sig = sign(null, Buffer.from(qrSigningMessage(id, version)), privateKey);
  return formatQrPayload(id, version, bytesToBase64Url(new Uint8Array(sig)));
}

describe('qr: base64url', () => {
  it('round-trips bytes of every length against Buffer', () => {
    for (let n = 0; n < 40; n++) {
      const bytes = new Uint8Array(Array.from({ length: n }, (_, i) => (i * 37 + n) % 256));
      const text = bytesToBase64Url(bytes);
      expect(text).toBe(Buffer.from(bytes).toString('base64url'));
      expect(Array.from(base64UrlToBytes(text) ?? [])).toEqual(Array.from(bytes));
    }
  });

  it('rejects non-canonical or foreign alphabets', () => {
    for (const bad of ['a', 'ab+c', 'ab/c', 'ab=c', 'AB']) {
      expect(base64UrlToBytes(bad), bad).toBeNull();
    }
  });

  it('uuid <-> 22 chars', () => {
    const short = uuidToBase64Url(ID);
    expect(short).toHaveLength(22);
    expect(base64UrlToUuid(short)).toBe(ID);
    expect(() => uuidToBase64Url('not-a-uuid')).toThrow();
    expect(base64UrlToUuid('short')).toBeNull();
  });
});

describe('qr: payload', () => {
  it('formats ALQR1.<22>.<version>.<86> and parses it back', () => {
    const payload = signedPayload(ID, 3);
    expect(payload).toMatch(/^ALQR1\.[A-Za-z0-9_-]{22}\.3\.[A-Za-z0-9_-]{86}$/);
    expect(payload.length).toBeLessThanOrEqual(QR_MAX_LENGTH);
    const parsed = parseQrPayload(`  ${payload}\n`);
    expect(parsed?.studentId).toBe(ID);
    expect(parsed?.qrVersion).toBe(3);
    expect(parsed?.message).toBe(qrSigningMessage(ID, 3));
    expect(parsed?.signature).toHaveLength(64);
  });

  it('rejects malformed payloads', () => {
    const good = signedPayload(ID, 1);
    const [p, id, , sig] = good.split('.');
    for (const bad of [
      '',
      'hello',
      good.replace('ALQR1', 'ALQR2'),
      `${p}.${id}.0.${sig}`,
      `${p}.${id}.01.${sig}`,
      `${p}.${id}.1234567890.${sig}`,
      `${p}.${id}.1.${sig?.slice(1)}`,
      `${p}.${id}x.1.${sig}`,
      `${good}.extra`,
      `${good.slice(0, -1)}+`,
    ]) {
      expect(parseQrPayload(bad), bad).toBeNull();
    }
  });

  it('qrSigningMessage refuses invalid versions', () => {
    for (const v of [0, -1, 1.5, 1_000_000_000]) expect(() => qrSigningMessage(ID, v)).toThrow();
  });
});

describe('qr: ALQR2 (B41, code of an academy of a pool)', () => {
  const ACADEMY = '0190f3a2-7c41-7d2e-9a0b-aaaaaaaaaaaa';
  const code = formatQrPayload(ID, 999_999_999, 'A'.repeat(86), ACADEMY);

  it('carries the academy and fits the longest body', () => {
    expect(code).toHaveLength(QR_MAX_LENGTH);
    const parsed = parseQrPayload(` ${code} `);
    expect(parsed).toMatchObject({ academyId: ACADEMY, studentId: ID, qrVersion: 999_999_999 });
    expect(parsed?.message).toBe(qrSigningMessage(ID, 999_999_999, ACADEMY));
    expect(parseQrPayload(formatQrPayload(ID, 1, 'A'.repeat(86)))?.academyId).toBeNull();
  });

  it('the two formats never mix', () => {
    const [, academy, student, version, sig] = code.split('.');
    for (const bad of [
      `ALQR1.${academy}.${student}.${version}.${sig}`,
      `ALQR2.${student}.${version}.${sig}`,
      `ALQR3.${academy}.${student}.${version}.${sig}`,
      `ALQR2.${academy?.slice(1)}.${student}.${version}.${sig}`,
      `ALQR2.${'_'.repeat(22)}.${student}.${version}.${sig}`,
    ]) {
      expect(parseQrPayload(bad), bad).toBeNull();
    }
  });
});

describe('qr: verifyQrSignature (WebCrypto)', () => {
  it('accepts the right key, rejects another key, tampering and bad keys', async () => {
    const { privateKey, publicRaw } = keyPair();
    const payload = signedPayload(ID, 2, privateKey);
    const parsed = parseQrPayload(payload);
    if (!parsed) throw new Error('parse failed');
    expect(await verifyQrSignature(parsed, publicRaw)).toBe(true);
    expect(await verifyQrSignature(parsed, keyPair().publicRaw)).toBe(false);
    // Same signature, other version (rotated) → invalid
    const forged = parseQrPayload(payload.replace('.2.', '.3.'));
    if (!forged) throw new Error('parse failed');
    expect(await verifyQrSignature(forged, publicRaw)).toBe(false);
    expect(await verifyQrSignature(parsed, 'not-a-key')).toBe(false);
    expect(await verifyQrSignature(parsed, publicRaw.slice(2))).toBe(false);
  });
});

describe('qr: QrRotateSchema', () => {
  it('reason optional, strict', () => {
    expect(QrRotateSchema.safeParse({}).success).toBe(true);
    expect(QrRotateSchema.parse({ reason: '  Celular perdido ' }).reason).toBe('Celular perdido');
    expect(QrRotateSchema.safeParse({ qrVersion: 9 }).success).toBe(false);
  });
});
