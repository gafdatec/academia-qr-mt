import {
  createHash,
  createPrivateKey,
  createPublicKey,
  type KeyObject,
  sign,
  verify,
} from 'node:crypto';
import {
  bytesToBase64Url,
  formatQrPayload,
  type ParsedQr,
  type QrPublicKeyDto,
  qrSigningMessage,
} from '@alq/shared';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';

/** PKCS#8 DER header of an Ed25519 private key; the 32-byte seed follows it (RFC 8410). */
const PKCS8_ED25519_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

/** Ed25519 key from a 32-byte base64url seed (QR_SIGNING_PRIVATE_KEY). */
export function privateKeyFromSeed(seed: string): KeyObject {
  const raw = Buffer.from(seed, 'base64url');
  if (raw.length !== 32) throw new Error('QR signing key must be 32 bytes');
  return createPrivateKey({
    key: Buffer.concat([PKCS8_ED25519_PREFIX, raw]),
    format: 'der',
    type: 'pkcs8',
  });
}

/**
 * Signs and verifies student QR payloads (ARQUITECTURA §7.1). The private key never leaves
 * this service; the raw public key is published for the offline scanner.
 */
@Injectable()
export class QrSigner {
  private readonly privateKey: KeyObject;
  private readonly publicKey: KeyObject;
  readonly publicKeyInfo: QrPublicKeyDto;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.privateKey = privateKeyFromSeed(config.QR_SIGNING_PRIVATE_KEY);
    this.publicKey = createPublicKey(this.privateKey);
    const raw = this.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
    this.publicKeyInfo = {
      algorithm: 'Ed25519',
      publicKey: bytesToBase64Url(new Uint8Array(raw)),
      keyId: createHash('sha256').update(raw).digest().subarray(0, 8).toString('base64url'),
    };
  }

  /** Signed payload for a student and QR version. */
  payload(studentId: string, qrVersion: number): string {
    const signature = sign(
      null,
      Buffer.from(qrSigningMessage(studentId, qrVersion)),
      this.privateKey,
    );
    return formatQrPayload(studentId, qrVersion, signature.toString('base64url'));
  }

  /** True when the parsed QR was signed by this key. Never throws. */
  verify(qr: ParsedQr): boolean {
    try {
      return verify(null, Buffer.from(qr.message), this.publicKey, qr.signature);
    } catch {
      return false;
    }
  }
}
