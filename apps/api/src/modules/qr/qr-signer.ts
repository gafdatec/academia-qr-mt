import {
  createHash,
  createPrivateKey,
  createPublicKey,
  hkdfSync,
  type KeyObject,
  sign,
  verify,
} from 'node:crypto';
import { requireAcademyId } from '@alq/database';
import {
  base64UrlToBytes,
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
/** SPKI DER header of a raw Ed25519 public key. */
const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
/** Academies whose key is kept in memory (deriving one takes well under a millisecond). */
const KEY_CACHE_MAX = 500;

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

/** B41 · seed of one academy: HKDF-SHA256 of the master seed, bound to the academy id. */
export function academySeed(master: string, academyId: string): string {
  const info = `alq:qr:v2:${academyId}`;
  return Buffer.from(
    hkdfSync('sha256', Buffer.from(master, 'base64url'), Buffer.alloc(0), info, 32),
  ).toString('base64url');
}

interface SigningKey {
  privateKey: KeyObject;
  publicKey: KeyObject;
  info: QrPublicKeyDto;
}

function signingKey(seed: string, academyId: string | null): SigningKey {
  const privateKey = privateKeyFromSeed(seed);
  const publicKey = createPublicKey(privateKey);
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return {
    privateKey,
    publicKey,
    info: {
      algorithm: 'Ed25519',
      publicKey: bytesToBase64Url(new Uint8Array(raw)),
      keyId: createHash('sha256').update(raw).digest().subarray(0, 8).toString('base64url'),
      ...(academyId ? { academyId } : {}),
    },
  };
}

/**
 * Signs and verifies student QR payloads (ARQUITECTURA §7.1). The private key never leaves
 * this service; the raw public key is published for the offline scanner.
 * B41 · dedicated installation: ALQR1 codes with QR_SIGNING_PRIVATE_KEY, as always. Pool: that
 * key is only the master; each academy signs ALQR2 codes (they name the academy) with its own
 * derived key, so a code of one academy is never valid in another, whatever the student id.
 */
@Injectable()
export class QrSigner {
  private readonly own: SigningKey;
  private readonly keys = new Map<string, SigningKey>();

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.own = signingKey(config.QR_SIGNING_PRIVATE_KEY, null);
  }

  /** Academy of the codes signed here: null in a dedicated installation. */
  private academyId(): string | null {
    return this.config.TENANCY_MODE === 'pool' ? requireAcademyId() : null;
  }

  private key(academyId: string | null): SigningKey {
    if (!academyId) return this.own;
    let key = this.keys.get(academyId);
    if (!key) {
      key = signingKey(academySeed(this.config.QR_SIGNING_PRIVATE_KEY, academyId), academyId);
      if (this.keys.size >= KEY_CACHE_MAX) this.keys.clear();
      this.keys.set(academyId, key);
    }
    return key;
  }

  /** Public key of the codes signed now (in a pool, the current academy's). */
  get publicKeyInfo(): QrPublicKeyDto {
    return this.key(this.academyId()).info;
  }

  /** Signed payload for a student and QR version. */
  payload(studentId: string, qrVersion: number): string {
    const academyId = this.academyId();
    const signature = sign(
      null,
      Buffer.from(qrSigningMessage(studentId, qrVersion, academyId)),
      this.key(academyId).privateKey,
    );
    return formatQrPayload(studentId, qrVersion, signature.toString('base64url'), academyId);
  }

  /**
   * True when the parsed QR was signed for the current academy. Never throws on a bad code. An
   * ALQR1 code in a pool is only checked against `legacyKey` (raw public key the academy brought
   * from its dedicated installation, see QrVerifier); the master key never signs anything.
   */
  verify(qr: ParsedQr, legacyKey: string | null = null): boolean {
    const academyId = this.academyId();
    if (qr.academyId !== null && qr.academyId !== academyId) return false;
    try {
      const legacy = academyId !== null && qr.academyId === null;
      const publicKey = legacy ? publicKeyOf(legacyKey) : this.key(academyId).publicKey;
      return !!publicKey && verify(null, Buffer.from(qr.message), publicKey, qr.signature);
    } catch {
      return false;
    }
  }
}

function publicKeyOf(raw: string | null): KeyObject | null {
  const bytes = raw ? base64UrlToBytes(raw) : null;
  if (bytes?.length !== 32) return null;
  return createPublicKey({
    key: Buffer.concat([SPKI_ED25519_PREFIX, bytes]),
    format: 'der',
    type: 'spki',
  });
}
