import { z } from 'zod';
import { base64UrlToBytes, bytesToBase64Url } from './qr.js';

/**
 * B31 (decision 65) · signup inbox of the Panel Acadexy. Besides the mail, `POST /api/registro`
 * seals the signup document (the same text as the `.json` attachment) with the PANEL's public
 * key and stores it in Cloudflare KV for 7 days; the panel (local, PB6) pulls it from
 * `GET /api/panel/registros`, opens it with its private key and acknowledges with `DELETE`.
 * Cloudflare only ever holds ciphertext. Contract copied by the panel (`@acp/contracts` 1.2.0).
 *
 * Scheme (WebCrypto only, same code in Workers, browsers and Node 24):
 *   ephemeral ECDH P-256 key pair → shared secret with the panel key (deriveBits 256)
 *   → HKDF-SHA-256 (salt = epk ‖ recipient public key, info = INBOX_HKDF_INFO) → AES-256-GCM key
 *   → encrypt with a random 12-byte IV and AAD = `v|kid|id|createdAt` (binds the envelope fields).
 * Keys: the panel public key is the raw uncompressed P-256 point (65 bytes, base64url, 87 chars);
 * `kid` = first 16 base64url chars of its SHA-256, so the panel spots a key change.
 */
export const INBOX_ENVELOPE_VERSION = 'acadexy.inbox/1';
export const INBOX_HKDF_INFO = 'acadexy.inbox/1 aes-256-gcm';
/** KV key of a sealed signup: `signup:<submissionId>` (retries overwrite the same key). */
export const INBOX_KEY_PREFIX = 'signup:';
/** Native KV expiry: what the panel did not pick up in 7 days disappears (the mail stays). */
export const INBOX_TTL_SECONDS = 7 * 24 * 60 * 60;
/** Largest document sealed (a real signup is ~3 KB; the site body is capped at 16 KB). */
export const INBOX_PLAINTEXT_MAX_BYTES = 32 * 1024;
export const INBOX_ENVELOPE_MAX_LENGTH = 48_000;
/** Envelopes returned by one `GET /api/panel/registros` (one KV list + up to N reads). */
export const INBOX_PULL_MAX_ITEMS = 20;
/** Ids acknowledged by one `DELETE /api/panel/registros`. */
export const INBOX_ACK_MAX_IDS = 50;
/** Pull token of the panel: 32 random bytes, base64url (the site only keeps its SHA-256). */
export const INBOX_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
export const INBOX_PUBLIC_KEY_RE = /^[A-Za-z0-9_-]{87}$/;
export const INBOX_KID_RE = /^[A-Za-z0-9_-]{16}$/;

const UUID_LOWER = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const InboxEnvelopeSchema = z
  .object({
    v: z.literal(INBOX_ENVELOPE_VERSION),
    /** `submissionId` of the signup (lowercase UUID), also the KV key suffix. */
    id: z.string().regex(UUID_LOWER),
    createdAt: z.iso.datetime(),
    kid: z.string().regex(INBOX_KID_RE),
    /** Ephemeral public key, raw uncompressed P-256 point. */
    epk: z.string().regex(INBOX_PUBLIC_KEY_RE),
    iv: z.string().regex(/^[A-Za-z0-9_-]{16}$/),
    /** Ciphertext + 16-byte GCM tag. */
    ct: z.string().regex(/^[A-Za-z0-9_-]{22,44000}$/),
  })
  .strict();
export type InboxEnvelope = z.output<typeof InboxEnvelopeSchema>;

/** What `GET /api/panel/registros` answers. */
export interface InboxPullAnswer {
  ok: true;
  items: { id: string; envelope: string }[];
  /** More envelopes are waiting (the panel pulls again on its next round). */
  more: boolean;
}

export class InboxCryptoError extends Error {
  constructor(readonly reason: 'KEY' | 'KID' | 'TOO_LARGE' | 'DECRYPT') {
    super(`inbox: ${reason}`);
    this.name = 'InboxCryptoError';
  }
}

const subtle = () => globalThis.crypto.subtle;
/** WebCrypto key type without DOM lib typings (works with the Node and Workers globals). */
export type InboxCryptoKey = Awaited<ReturnType<typeof globalThis.crypto.subtle.importKey>>;
const utf8 = (text: string) => new TextEncoder().encode(text);
/** Copy into a fresh ArrayBuffer (WebCrypto typings want `Uint8Array<ArrayBuffer>`). */
const buf = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(bytes);

export const inboxKvKey = (id: string): string => `${INBOX_KEY_PREFIX}${id}`;

/** Raw panel public key (65 bytes, 0x04 prefix) or null when malformed. */
export function parseInboxPublicKey(text: string): Uint8Array<ArrayBuffer> | null {
  const trimmed = text.trim();
  if (!INBOX_PUBLIC_KEY_RE.test(trimmed)) return null;
  const raw = base64UrlToBytes(trimmed);
  return raw?.length === 65 && raw[0] === 0x04 ? buf(raw) : null;
}

export async function inboxKeyId(publicKey: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await subtle().digest('SHA-256', buf(publicKey)));
  return bytesToBase64Url(digest).slice(0, 16);
}

/** Additional authenticated data: the envelope fields that are not secret. */
export const inboxAad = (e: Pick<InboxEnvelope, 'v' | 'kid' | 'id' | 'createdAt'>): string =>
  `${e.v}|${e.kid}|${e.id}|${e.createdAt}`;

async function aesKey(
  shared: ArrayBuffer,
  epk: Uint8Array,
  recipient: Uint8Array,
  usage: 'encrypt' | 'decrypt',
): Promise<InboxCryptoKey> {
  const ikm = await subtle().importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const salt = new Uint8Array(epk.length + recipient.length);
  salt.set(epk, 0);
  salt.set(recipient, epk.length);
  return subtle().deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: utf8(INBOX_HKDF_INFO) },
    ikm,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

/** Seals `plaintext` for the panel key. Throws InboxCryptoError (KEY, TOO_LARGE). */
export async function sealInbox(input: {
  plaintext: string;
  recipientPublicKey: string;
  id: string;
  createdAt: Date;
}): Promise<InboxEnvelope> {
  const recipient = parseInboxPublicKey(input.recipientPublicKey);
  if (!recipient) throw new InboxCryptoError('KEY');
  const data = utf8(input.plaintext);
  if (data.length > INBOX_PLAINTEXT_MAX_BYTES) throw new InboxCryptoError('TOO_LARGE');
  let panelKey: InboxCryptoKey;
  try {
    panelKey = await subtle().importKey(
      'raw',
      recipient,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    );
  } catch {
    throw new InboxCryptoError('KEY');
  }
  const eph = await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ]);
  const epk = new Uint8Array(await subtle().exportKey('raw', eph.publicKey));
  const shared = await subtle().deriveBits({ name: 'ECDH', public: panelKey }, eph.privateKey, 256);
  const key = await aesKey(shared, epk, recipient, 'encrypt');
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const header = {
    v: INBOX_ENVELOPE_VERSION,
    id: input.id.toLowerCase(),
    createdAt: input.createdAt.toISOString(),
    kid: await inboxKeyId(recipient),
  } as const;
  const ct = new Uint8Array(
    await subtle().encrypt(
      { name: 'AES-GCM', iv, additionalData: utf8(inboxAad(header)) },
      key,
      buf(data),
    ),
  );
  return {
    ...header,
    epk: bytesToBase64Url(epk),
    iv: bytesToBase64Url(iv),
    ct: bytesToBase64Url(ct),
  };
}

/** Strict parse of a stored envelope; null when it is not one. */
export function parseInboxEnvelope(text: string): InboxEnvelope | null {
  if (text.length > INBOX_ENVELOPE_MAX_LENGTH) return null;
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const r = InboxEnvelopeSchema.safeParse(json);
  return r.success ? r.data : null;
}

/**
 * Opens an envelope with the panel key pair (`privateKey`: ECDH P-256 CryptoKey with
 * `deriveBits`). Throws InboxCryptoError: KID (sealed for another key), KEY, DECRYPT (tampered).
 */
export async function openInbox(
  envelope: InboxEnvelope,
  privateKey: InboxCryptoKey,
  recipientPublicKey: string,
): Promise<string> {
  const recipient = parseInboxPublicKey(recipientPublicKey);
  if (!recipient) throw new InboxCryptoError('KEY');
  if (envelope.kid !== (await inboxKeyId(recipient))) throw new InboxCryptoError('KID');
  const epk = base64UrlToBytes(envelope.epk);
  const iv = base64UrlToBytes(envelope.iv);
  const ct = base64UrlToBytes(envelope.ct);
  if (epk?.length !== 65 || iv?.length !== 12 || !ct || ct.length < 17) {
    throw new InboxCryptoError('DECRYPT');
  }
  try {
    const ephKey = await subtle().importKey(
      'raw',
      buf(epk),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    );
    const shared = await subtle().deriveBits({ name: 'ECDH', public: ephKey }, privateKey, 256);
    const key = await aesKey(shared, epk, recipient, 'decrypt');
    const plain = await subtle().decrypt(
      { name: 'AES-GCM', iv: buf(iv), additionalData: utf8(inboxAad(envelope)) },
      key,
      buf(ct),
    );
    return new TextDecoder('utf-8', { fatal: true }).decode(plain);
  } catch {
    throw new InboxCryptoError('DECRYPT');
  }
}
