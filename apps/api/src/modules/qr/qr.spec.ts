import { parseQrPayload, verifyQrSignature } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { QrSigner } from './qr-signer.js';
import { qrSvg } from './qr-svg.js';

// RFC 8032 §7.1, test 1: secret key → public key.
const RFC_SECRET = Buffer.from(
  '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60',
  'hex',
).toString('base64url');
const RFC_PUBLIC = Buffer.from(
  'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a',
  'hex',
).toString('base64url');
const ID = '0190f3a2-7c41-7d2e-9a0b-3c4d5e6f7a8b';

const signer = (seed = RFC_SECRET) =>
  new QrSigner({ QR_SIGNING_PRIVATE_KEY: seed } as unknown as AppConfig);

describe('QrSigner', () => {
  it('derives the RFC 8032 public key from the seed', () => {
    const info = signer().publicKeyInfo;
    expect(info).toMatchObject({ algorithm: 'Ed25519', publicKey: RFC_PUBLIC });
    expect(info.keyId).toMatch(/^[A-Za-z0-9_-]{11}$/);
  });

  it('signs payloads that the shared WebCrypto verifier accepts', async () => {
    const s = signer();
    const parsed = parseQrPayload(s.payload(ID, 4));
    if (!parsed) throw new Error('parse failed');
    expect(parsed.qrVersion).toBe(4);
    expect(s.verify(parsed)).toBe(true);
    expect(await verifyQrSignature(parsed, s.publicKeyInfo.publicKey)).toBe(true);
  });

  it('rejects codes of another key and tampered versions', () => {
    const other = signer('AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA');
    const foreign = parseQrPayload(other.payload(ID, 1));
    const tampered = parseQrPayload(signer().payload(ID, 1).replace('.1.', '.2.'));
    if (!foreign || !tampered) throw new Error('parse failed');
    expect(signer().verify(foreign)).toBe(false);
    expect(signer().verify(tampered)).toBe(false);
  });

  it('refuses seeds that are not 32 bytes', () => {
    expect(() => signer('AAAA')).toThrow();
  });
});

describe('qrSvg', () => {
  it('renders a self-contained SVG', async () => {
    const svg = await qrSvg(signer().payload(ID, 1));
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).not.toMatch(/<script|href=|xlink/i);
  });
});
