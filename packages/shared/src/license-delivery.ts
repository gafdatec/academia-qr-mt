import { z } from 'zod';
import { INSTANCE_ID_RE, LICENSE_MAX_LENGTH } from './license.js';
import { base64UrlToBytes, bytesToBase64Url } from './qr.js';

/**
 * B32 (decision 66) · copy of the Panel Acadexy contract `@acp/contracts` 1.3.0
 * (`license-delivery.ts`, PB8), verbatim except the base64url import (`qr.ts` here). Change it only
 * together with the panel: its CI job `contracts` compares both. Automatic delivery of ALQL1 licenses. The panel seals the signed license for ONE installation and
 * puts it in Cloudflare KV (`license:<instanceId>`); the installation pulls it from
 * `GET /api/licencia` with its delivery token, opens it, activates it like `LICENSE_TOKEN` and
 * answers `POST /api/licencia` (stored as `license-ack:<instanceId>`, read by the panel).
 * Cloudflare only ever holds ciphertext and the SHA-256 of the token.
 *
 * Delivery token: 32 bytes base64url (43 chars), derived by the panel per installation (never
 * stored by the panel); set in Railway as `LICENSE_DELIVERY_TOKEN`.
 * Scheme (WebCrypto only): HKDF-SHA-256(ikm = token text, salt = LICENSE_DELIVERY_VERSION,
 *   info = `LICENSE_DELIVERY_HKDF_INFO|<instanceId>`) → AES-256-GCM, random 12-byte IV,
 *   AAD = `v|instanceId|licenseId|issuedAt` (binds the envelope fields).
 * The license inside is still checked with LICENSE_PUBLIC_KEY: the seal adds privacy, not trust.
 */
export const LICENSE_DELIVERY_VERSION = 'acadexy.license-delivery/1';
export const LICENSE_DELIVERY_HKDF_INFO = 'acadexy.license-delivery/1 aes-256-gcm';
export const LICENSE_DELIVERY_KEY_PREFIX = 'license:';
export const LICENSE_ACK_KEY_PREFIX = 'license-ack:';
/** KV entry (panel → site): sealed envelope + token hash; ~2 KB for a real license. */
export const LICENSE_DELIVERY_ENTRY_MAX_LENGTH = 16_000;
/** Body of `POST /api/licencia` (installation → site). */
export const LICENSE_ACK_MAX_BYTES = 1_024;
export const LICENSE_DELIVERY_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
export const LICENSE_ACK_RESULTS = ['ACTIVATED', 'UNCHANGED', 'REJECTED'] as const;
export type LicenseAckResult = (typeof LICENSE_ACK_RESULTS)[number];

const UUID_LOWER = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
/** An API error code of academia-qr (`LICENSE_CUSTOMER_MISMATCH`, …): never free text. */
const ERROR_CODE = /^[A-Z][A-Z0-9_]{1,63}$/;

export const LicenseDeliveryEnvelopeSchema = z
  .object({
    v: z.literal(LICENSE_DELIVERY_VERSION),
    instanceId: z.string().regex(INSTANCE_ID_RE),
    licenseId: z.string().regex(UUID_LOWER),
    issuedAt: z.iso.datetime(),
    iv: z.string().regex(/^[A-Za-z0-9_-]{16}$/),
    /** Ciphertext of the ALQL1 token + 16-byte GCM tag. */
    ct: z.string().regex(/^[A-Za-z0-9_-]{22,8000}$/),
  })
  .strict();
export type LicenseDeliveryEnvelope = z.output<typeof LicenseDeliveryEnvelopeSchema>;

/** KV value of `license:<instanceId>`, written only by the panel. */
export const LicenseDeliveryEntrySchema = z
  .object({
    v: z.literal(LICENSE_DELIVERY_VERSION),
    /** Lowercase hex SHA-256 of the installation's delivery token. */
    tokenSha256: z.string().regex(SHA256_HEX),
    envelope: LicenseDeliveryEnvelopeSchema,
  })
  .strict();
export type LicenseDeliveryEntry = z.output<typeof LicenseDeliveryEntrySchema>;

/** Body of `POST /api/licencia`: what the installation did with the license it pulled. */
export const LicenseAckSchema = z
  .object({
    licenseId: z.string().regex(UUID_LOWER),
    result: z.enum(LICENSE_ACK_RESULTS),
    /** Error code when REJECTED (e.g. LICENSE_CUSTOMER_MISMATCH), otherwise null. */
    code: z.string().regex(ERROR_CODE).nullable(),
  })
  .strict()
  .refine((a) => (a.result === 'REJECTED') === (a.code !== null), {
    path: ['code'],
    message: 'required only when REJECTED',
  });
export type LicenseAck = z.output<typeof LicenseAckSchema>;

/** KV value of `license-ack:<instanceId>`, written only by the site, read by the panel. */
export const LicenseAckRecordSchema = z
  .object({
    v: z.literal(LICENSE_DELIVERY_VERSION),
    licenseId: z.string().regex(UUID_LOWER),
    result: z.enum(LICENSE_ACK_RESULTS),
    code: z.string().regex(ERROR_CODE).nullable(),
    at: z.iso.datetime(),
  })
  .strict();
export type LicenseAckRecord = z.output<typeof LicenseAckRecordSchema>;

/** What `GET /api/licencia` answers with 200. */
export interface LicenseDeliveryAnswer {
  ok: true;
  envelope: LicenseDeliveryEnvelope;
}

export class LicenseDeliveryError extends Error {
  constructor(readonly reason: 'TOKEN' | 'TOO_LARGE' | 'DECRYPT') {
    super(`license delivery: ${reason}`);
    this.name = 'LicenseDeliveryError';
  }
}

export const licenseDeliveryKvKey = (instanceId: string): string =>
  `${LICENSE_DELIVERY_KEY_PREFIX}${instanceId}`;
export const licenseAckKvKey = (instanceId: string): string =>
  `${LICENSE_ACK_KEY_PREFIX}${instanceId}`;

const subtle = () => globalThis.crypto.subtle;
type DeliveryCryptoKey = Awaited<ReturnType<typeof globalThis.crypto.subtle.importKey>>;
const utf8 = (text: string) => new TextEncoder().encode(text);
const buf = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(bytes);

/** Lowercase hex SHA-256 of a delivery token (what the KV entry and the site keep). */
export async function deliveryTokenSha256(token: string): Promise<string> {
  const digest = new Uint8Array(await subtle().digest('SHA-256', utf8(token)));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const licenseDeliveryAad = (
  e: Pick<LicenseDeliveryEnvelope, 'v' | 'instanceId' | 'licenseId' | 'issuedAt'>,
): string => `${e.v}|${e.instanceId}|${e.licenseId}|${e.issuedAt}`;

async function aesKey(
  token: string,
  instanceId: string,
  usage: 'encrypt' | 'decrypt',
): Promise<DeliveryCryptoKey> {
  if (!LICENSE_DELIVERY_TOKEN_RE.test(token)) throw new LicenseDeliveryError('TOKEN');
  const ikm = await subtle().importKey('raw', utf8(token), 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: utf8(LICENSE_DELIVERY_VERSION),
      info: utf8(`${LICENSE_DELIVERY_HKDF_INFO}|${instanceId}`),
    },
    ikm,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

/** Seals an ALQL1 token for one installation. `iv` only for golden tests. */
export async function sealLicense(input: {
  license: string;
  deliveryToken: string;
  instanceId: string;
  licenseId: string;
  issuedAt: string;
  iv?: Uint8Array;
}): Promise<LicenseDeliveryEnvelope> {
  const data = utf8(input.license.trim());
  if (data.length > LICENSE_MAX_LENGTH) throw new LicenseDeliveryError('TOO_LARGE');
  const key = await aesKey(input.deliveryToken, input.instanceId, 'encrypt');
  const iv = input.iv ?? globalThis.crypto.getRandomValues(new Uint8Array(12));
  if (iv.length !== 12) throw new LicenseDeliveryError('DECRYPT');
  const header = {
    v: LICENSE_DELIVERY_VERSION,
    instanceId: input.instanceId,
    licenseId: input.licenseId.toLowerCase(),
    issuedAt: input.issuedAt,
  } as const;
  const ct = new Uint8Array(
    await subtle().encrypt(
      { name: 'AES-GCM', iv: buf(iv), additionalData: utf8(licenseDeliveryAad(header)) },
      key,
      buf(data),
    ),
  );
  return { ...header, iv: bytesToBase64Url(iv), ct: bytesToBase64Url(ct) };
}

/**
 * Opens an envelope with the installation's delivery token. Returns the ALQL1 text (still to be
 * verified with LICENSE_PUBLIC_KEY). Throws LicenseDeliveryError: TOKEN, DECRYPT (wrong token,
 * another installation or tampered).
 */
export async function openLicense(
  envelope: LicenseDeliveryEnvelope,
  deliveryToken: string,
): Promise<string> {
  const key = await aesKey(deliveryToken, envelope.instanceId, 'decrypt');
  const iv = base64UrlToBytes(envelope.iv);
  const ct = base64UrlToBytes(envelope.ct);
  if (iv?.length !== 12 || !ct || ct.length < 17) throw new LicenseDeliveryError('DECRYPT');
  let plain: ArrayBuffer;
  try {
    plain = await subtle().decrypt(
      { name: 'AES-GCM', iv: buf(iv), additionalData: utf8(licenseDeliveryAad(envelope)) },
      key,
      buf(ct),
    );
  } catch {
    throw new LicenseDeliveryError('DECRYPT');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(plain);
  } catch {
    throw new LicenseDeliveryError('DECRYPT');
  }
}

/** Strict parse of a JSON text with `schema`; null when it is not one (or too long). */
function parseJson<T>(text: string, max: number, schema: z.ZodType<T>): T | null {
  if (text.length > max) return null;
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const r = schema.safeParse(json);
  return r.success ? r.data : null;
}

export const parseLicenseDeliveryEntry = (text: string): LicenseDeliveryEntry | null =>
  parseJson(text, LICENSE_DELIVERY_ENTRY_MAX_LENGTH, LicenseDeliveryEntrySchema);

export const parseLicenseAckRecord = (text: string): LicenseAckRecord | null =>
  parseJson(text, LICENSE_ACK_MAX_BYTES, LicenseAckRecordSchema);
