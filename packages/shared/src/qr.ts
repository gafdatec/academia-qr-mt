import { z } from 'zod';
import { QR_PREFIX, QR_PREFIX_V2 } from './constants.js';

/**
 * Signed student QR (ARQUITECTURA §7.1):
 *   `ALQR1.<studentId as base64url, 22 chars>.<qrVersion>.<Ed25519 signature base64url, 86 chars>`
 * The signature covers `ALQR1.<studentId b64url>.<qrVersion>`. The private key lives only in
 * the API; anyone with the public key (the offline scanner) can verify, nobody can forge.
 * No name or document travels in the QR. Rotating = `qrVersion + 1` (old codes stop working).
 *
 * B41 · in a pool every academy signs with its own key and the code names the academy:
 *   `ALQR2.<academyId, 22 chars>.<studentId, 22 chars>.<qrVersion>.<signature, 86 chars>`
 */
export const QR_MAX_VERSION = 999_999_999;
/** Longest valid payload (9-digit version): used to cap request bodies. */
export const QR_MAX_LENGTH = QR_PREFIX_V2.length + 1 + 22 + 1 + 22 + 1 + 9 + 1 + 86;

const PAYLOAD_RE =
  /^(?:ALQR1|ALQR2\.([A-Za-z0-9_-]{22}))\.([A-Za-z0-9_-]{22})\.([1-9][0-9]{0,8})\.([A-Za-z0-9_-]{86})$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Bytes → base64url without padding (works in the browser and in Node). */
export function bytesToBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = ((bytes[i] ?? 0) << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = Math.min(4, Math.ceil(((bytes.length - i) * 8) / 6));
    for (let j = 0; j < chars; j++) out += B64URL[(n >> (18 - 6 * j)) & 63];
  }
  return out;
}

/** base64url (no padding) → bytes; null when the text is not canonical base64url. */
export function base64UrlToBytes(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((text.length * 6) / 8));
  let acc = 0;
  let bits = 0;
  let k = 0;
  for (const ch of text) {
    acc = (acc << 6) | B64URL.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[k++] = (acc >> bits) & 0xff;
    }
  }
  // Canonical form only: the unused low bits of the last char must be zero.
  if (bits > 0 && (acc & ((1 << bits) - 1)) !== 0) return null;
  return out;
}

/** UUID (any version) → 22-char base64url of its 16 bytes. */
export function uuidToBase64Url(uuid: string): string {
  if (!UUID_RE.test(uuid)) throw new Error('invalid uuid');
  const hex = uuid.replaceAll('-', '');
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytesToBase64Url(bytes);
}

/** 22-char base64url → lowercase UUID; null when malformed. */
export function base64UrlToUuid(text: string): string | null {
  if (text.length !== 22) return null;
  const bytes = base64UrlToBytes(text);
  if (bytes?.length !== 16) return null;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * The exact text that is signed: `ALQR1.<studentId b64url>.<qrVersion>`, or with an academy
 * (B41) `ALQR2.<academyId b64url>.<studentId b64url>.<qrVersion>`.
 */
export function qrSigningMessage(
  studentId: string,
  qrVersion: number,
  academyId: string | null = null,
): string {
  if (!Number.isInteger(qrVersion) || qrVersion < 1 || qrVersion > QR_MAX_VERSION) {
    throw new Error('invalid qrVersion');
  }
  const prefix = academyId ? `${QR_PREFIX_V2}.${uuidToBase64Url(academyId)}` : QR_PREFIX;
  return `${prefix}.${uuidToBase64Url(studentId)}.${qrVersion}`;
}

export function formatQrPayload(
  studentId: string,
  qrVersion: number,
  signature: string,
  academyId: string | null = null,
): string {
  return `${qrSigningMessage(studentId, qrVersion, academyId)}.${signature}`;
}

export interface ParsedQr {
  studentId: string;
  qrVersion: number;
  /** B41: academy named by an ALQR2 code; null = ALQR1 (dedicated installation). */
  academyId: string | null;
  /** Signed text (everything before the last dot). */
  message: string;
  signature: Uint8Array;
}

/** Strict parse of a scanned text (surrounding whitespace ignored); null when not an ALQR code. */
export function parseQrPayload(text: string): ParsedQr | null {
  const clean = text.trim();
  const m = PAYLOAD_RE.exec(clean);
  if (!m) return null;
  const [, academy64, id64 = '', version = '', sig64 = ''] = m;
  const academyId = academy64 === undefined ? null : base64UrlToUuid(academy64);
  const studentId = base64UrlToUuid(id64);
  const signature = base64UrlToBytes(sig64);
  if (academy64 !== undefined && !academyId) return null;
  if (!studentId || !signature || signature.length !== 64) return null;
  return {
    studentId,
    qrVersion: Number(version),
    academyId,
    message: clean.slice(0, clean.lastIndexOf('.')),
    signature,
  };
}

/**
 * Verifies a parsed QR with the raw Ed25519 public key (32 bytes, base64url) using WebCrypto
 * (Node ≥ 22, Chrome 137+, Safari 17+, Firefox 129+). The API verifies with `node:crypto`;
 * this is for the offline scanner. Returns false (never throws) on any failure.
 */
export async function verifyQrSignature(qr: ParsedQr, publicKey: string): Promise<boolean> {
  try {
    const raw = base64UrlToBytes(publicKey);
    if (raw?.length !== 32) return false;
    const subtle = globalThis.crypto.subtle;
    const key = await subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
    return await subtle.verify(
      { name: 'Ed25519' },
      key,
      qr.signature,
      new TextEncoder().encode(qr.message),
    );
  } catch {
    return false;
  }
}

/** Why a well-formed code is not accepted by an academy's scanner. */
export type QrCheck = 'ok' | 'other-academy' | 'invalid';

/**
 * B41 · checks a code against the key of the academy (`GET /qr/public-key` or the roster), with
 * the same rules as the API: in a pool an ALQR2 code must name this academy, and an ALQR1 code is
 * only accepted with the key the academy brought from its dedicated installation.
 */
export async function checkQrForAcademy(qr: ParsedQr, key: QrPublicKeyDto): Promise<QrCheck> {
  if (qr.academyId !== null && qr.academyId !== (key.academyId ?? null)) return 'other-academy';
  const publicKey = qr.academyId === null && key.academyId ? key.legacyPublicKey : key.publicKey;
  return publicKey && (await verifyQrSignature(qr, publicKey)) ? 'ok' : 'invalid';
}

/** Optional reason when staff rotate a student's QR (lost phone, shared screenshot…). */
export const QrRotateSchema = z
  .object({ reason: z.string().trim().min(3).max(200).optional() })
  .strict();
export type QrRotateData = z.output<typeof QrRotateSchema>;

export interface QrCodeDto {
  studentId: string;
  qrVersion: number;
  rotatedAt: string | null;
  /** Text encoded in the QR image. */
  payload: string;
  /** Ready-to-render SVG of the payload (no external resources). */
  svg: string;
}

export interface QrPublicKeyDto {
  algorithm: 'Ed25519';
  /** Raw 32-byte public key, base64url (`NEXT_PUBLIC_QR_PUBLIC_KEY` of the web). */
  publicKey: string;
  /** First 8 bytes of SHA-256(public key), base64url: lets clients detect a stale key. */
  keyId: string;
  /** B41, pool only: the academy of the key; its codes are ALQR2. Absent = ALQR1 codes. */
  academyId?: string;
  /** B41, pool only: key of the ALQR1 codes the academy had in its dedicated installation. */
  legacyPublicKey?: string;
}
