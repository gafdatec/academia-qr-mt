import { z } from 'zod';
import { base64UrlToBytes, bytesToBase64Url } from './qr.js';

/**
 * B33 (decision 67) · copy of the Panel Acadexy contract `@acp/contracts` 1.4.0 (PB12), verbatim
 * except the base64url import (`qr.ts`); change it only with the panel (CI job `contracts`).
 * SUNAT (SEE-Del contribuyente) asks the issuer to let ONLY the buyer see their documents on a web
 * page for one year.
 *
 * The panel seals every ACCEPTED/OBSERVED factura, boleta and credit note with the data the buyer
 * knows (series-number, issue date, total and their DNI/RUC/CE) plus a PEPPER that only the panel
 * (`RECEIPT_PEPPER_FILE`) and the site (Pages secret `RECEIPT_PEPPER`) have, and puts it in
 * Cloudflare KV (`receipt:<id>`, `receipt-beta:<id>` for beta tests) with an expiration. The site
 * page asks for those fields, recomputes the id and the key and opens the entry; a wrong field
 * gives the same "not found" as a missing document. Cloudflare only ever holds ciphertext, and
 * without the pepper a copy of KV cannot be brute-forced.
 *
 * Scheme (WebCrypto only):
 *   canonical = `v|issuerRuc|series|number|issueDate|totalCents|customerDocument`
 *   id  = base64url(HMAC-SHA-256(pepper, `id|<canonical>`))            (43 chars, the KV key)
 *   key = HKDF-SHA-256(ikm = HMAC-SHA-256(pepper, `key|<canonical>`), salt = v,
 *                      info = RECEIPT_HKDF_INFO) → AES-256-GCM, random 12-byte IV,
 *   AAD = `v|id|environment`.
 */
export const RECEIPT_VERSION = 'acadexy.receipt/1';
export const RECEIPT_HKDF_INFO = 'acadexy.receipt/1 aes-256-gcm';
export const RECEIPT_KEY_PREFIX = 'receipt:';
export const RECEIPT_BETA_KEY_PREFIX = 'receipt-beta:';
/** Days a PRODUCTION receipt stays readable after its issue date (SUNAT: 1 year; +30 margin). */
export const RECEIPT_PUBLIC_DAYS_DEFAULT = 395;
/** Beta receipts are only for testing the page: they expire after 7 days. */
export const RECEIPT_BETA_TTL_SECONDS = 7 * 24 * 3600;
/** Each file inside (PDF, XML, CDR), decoded. */
export const RECEIPT_FILE_MAX_BYTES = 400_000;
/** KV value (envelope JSON). */
export const RECEIPT_ENTRY_MAX_LENGTH = 1_800_000;
/** Pepper: 32 random bytes, base64url (43 chars). */
export const RECEIPT_PEPPER_RE = /^[A-Za-z0-9_-]{43}$/;
/** F001/B001 (factura/boleta) and FC01/BC01 (their credit notes); FC99/BC99 are beta checks. */
export const RECEIPT_SERIES_RE = /^[FB](?:C\d{2}|\d{3})$/;
export const RECEIPT_DOCUMENT_RE = /^[A-Z0-9]{8,15}$/;
export const RECEIPT_ID_RE = /^[A-Za-z0-9_-]{43}$/;
export const RECEIPT_ENVIRONMENTS = ['BETA', 'PRODUCTION'] as const;
export type ReceiptEnvironment = (typeof RECEIPT_ENVIRONMENTS)[number];
/** SUNAT catalog 01: 01 factura, 03 boleta, 07 nota de crédito. */
export const RECEIPT_TYPES = ['01', '03', '07'] as const;
export type ReceiptType = (typeof RECEIPT_TYPES)[number];

const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TOTAL_MAX = 9_999_999_999;
const B64URL_FILE = /^[A-Za-z0-9_-]*$/;
const fileText = (max: number) =>
  z
    .string()
    .max(Math.ceil((max * 4) / 3) + 4)
    .regex(B64URL_FILE);

/** The type of a series: FC../BC.. are credit notes, F… facturas, B… boletas. */
export function receiptTypeOfSeries(series: string): ReceiptType | null {
  if (!RECEIPT_SERIES_RE.test(series)) return null;
  if (series[1] === 'C') return '07';
  return series[0] === 'F' ? '01' : '03';
}

/** What the buyer types (already normalized by the page: upper case, cents, ISO date). */
export const ReceiptLookupSchema = z
  .object({
    series: z.string().regex(RECEIPT_SERIES_RE),
    number: z.number().int().min(1).max(99_999_999),
    issueDate: z.string().regex(ISO_DATE),
    totalCents: z.number().int().min(1).max(TOTAL_MAX),
    customerDocument: z.string().regex(RECEIPT_DOCUMENT_RE),
  })
  .strict();
export type ReceiptLookup = z.output<typeof ReceiptLookupSchema>;

const DocRefSchema = z
  .object({ series: z.string().regex(RECEIPT_SERIES_RE), number: z.number().int().min(1) })
  .strict();

/** The sealed document (what the page shows and lets the buyer download). */
export const ReceiptPayloadSchema = z
  .object({
    v: z.literal(RECEIPT_VERSION),
    environment: z.enum(RECEIPT_ENVIRONMENTS),
    issuer: z
      .object({ ruc: z.string().regex(/^\d{11}$/), name: z.string().min(1).max(200) })
      .strict(),
    type: z.enum(RECEIPT_TYPES),
    series: z.string().regex(RECEIPT_SERIES_RE),
    number: z.number().int().min(1).max(99_999_999),
    issueDate: z.string().regex(ISO_DATE),
    currency: z.literal('PEN'),
    amountCents: z.number().int().min(0).max(TOTAL_MAX),
    igvCents: z.number().int().min(0).max(TOTAL_MAX),
    totalCents: z.number().int().min(1).max(TOTAL_MAX),
    customerDocumentType: z.enum(['RUC', 'DNI', 'CE']),
    customerDocument: z.string().regex(RECEIPT_DOCUMENT_RE),
    customerName: z.string().min(1).max(200),
    description: z.string().min(1).max(500),
    /** SUNAT's answer: ACCEPTED, or OBSERVED (accepted with observations). */
    status: z.enum(['ACCEPTED', 'OBSERVED']),
    /** Factura/boleta cancelled by an accepted credit note (that note). */
    cancelledBy: DocRefSchema.nullable(),
    /** Credit note only: the factura/boleta it cancels. */
    reference: DocRefSchema.nullable(),
    publishedAt: z.iso.datetime(),
    /** Last day (Lima) the site keeps it. */
    availableUntil: z.string().regex(ISO_DATE),
    files: z
      .object({
        pdf: fileText(RECEIPT_FILE_MAX_BYTES),
        xml: fileText(RECEIPT_FILE_MAX_BYTES),
        cdr: fileText(RECEIPT_FILE_MAX_BYTES).nullable(),
      })
      .strict(),
  })
  .strict()
  .refine((p) => receiptTypeOfSeries(p.series) === p.type, { path: ['series'] })
  .refine((p) => (p.type === '07') === (p.reference !== null), { path: ['reference'] });
export type ReceiptPayload = z.output<typeof ReceiptPayloadSchema>;

/** KV value of `receipt:<id>` / `receipt-beta:<id>`, written only by the panel. */
export const ReceiptEntrySchema = z
  .object({
    v: z.literal(RECEIPT_VERSION),
    id: z.string().regex(RECEIPT_ID_RE),
    environment: z.enum(RECEIPT_ENVIRONMENTS),
    iv: z.string().regex(/^[A-Za-z0-9_-]{16}$/),
    ct: z.string().regex(/^[A-Za-z0-9_-]{22,}$/),
  })
  .strict();
export type ReceiptEntry = z.output<typeof ReceiptEntrySchema>;

export class ReceiptError extends Error {
  constructor(readonly reason: 'PEPPER' | 'LOOKUP' | 'TOO_LARGE' | 'DECRYPT' | 'PAYLOAD') {
    super(`receipt: ${reason}`);
    this.name = 'ReceiptError';
  }
}

export const receiptKvKey = (environment: ReceiptEnvironment, id: string): string =>
  `${environment === 'PRODUCTION' ? RECEIPT_KEY_PREFIX : RECEIPT_BETA_KEY_PREFIX}${id}`;

const subtle = () => globalThis.crypto.subtle;
const utf8 = (text: string) => new TextEncoder().encode(text);
const buf = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(bytes);
type ReceiptCryptoKey = Awaited<ReturnType<typeof globalThis.crypto.subtle.importKey>>;

export const receiptCanonical = (issuerRuc: string, l: ReceiptLookup): string =>
  [
    RECEIPT_VERSION,
    issuerRuc,
    l.series,
    String(l.number),
    l.issueDate,
    String(l.totalCents),
    l.customerDocument,
  ].join('|');

/** What the buyer must type to read a payload (the same fields the page asks for). */
export const lookupOf = (p: ReceiptPayload): ReceiptLookup => ({
  series: p.series,
  number: p.number,
  issueDate: p.issueDate,
  totalCents: p.totalCents,
  customerDocument: p.customerDocument,
});

async function hmac(pepper: string, text: string): Promise<Uint8Array> {
  const raw = RECEIPT_PEPPER_RE.test(pepper) ? base64UrlToBytes(pepper) : null;
  if (raw?.length !== 32) throw new ReceiptError('PEPPER');
  const key = await subtle().importKey('raw', buf(raw), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  return new Uint8Array(await subtle().sign('HMAC', key, buf(utf8(text))));
}

/** Id (KV key without prefix) and AES key for one lookup. */
export async function receiptKeys(
  pepper: string,
  issuerRuc: string,
  lookup: ReceiptLookup,
): Promise<{ id: string; key: ReceiptCryptoKey }> {
  const parsed = ReceiptLookupSchema.safeParse(lookup);
  if (!parsed.success || !/^\d{11}$/.test(issuerRuc)) throw new ReceiptError('LOOKUP');
  const canonical = receiptCanonical(issuerRuc, parsed.data);
  const id = bytesToBase64Url(await hmac(pepper, `id|${canonical}`));
  const ikm = await subtle().importKey(
    'raw',
    buf(await hmac(pepper, `key|${canonical}`)),
    'HKDF',
    false,
    ['deriveKey'],
  );
  const key = await subtle().deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: buf(utf8(RECEIPT_VERSION)),
      info: buf(utf8(RECEIPT_HKDF_INFO)),
    },
    ikm,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  return { id, key };
}

const aad = (id: string, environment: ReceiptEnvironment) =>
  buf(utf8(`${RECEIPT_VERSION}|${id}|${environment}`));

/** Seals a payload (panel side). `iv` only for golden tests. */
export async function sealReceipt(input: {
  pepper: string;
  payload: ReceiptPayload;
  iv?: Uint8Array;
}): Promise<ReceiptEntry> {
  const parsed = ReceiptPayloadSchema.safeParse(input.payload);
  if (!parsed.success) throw new ReceiptError('PAYLOAD');
  const payload = parsed.data;
  const { id, key } = await receiptKeys(input.pepper, payload.issuer.ruc, lookupOf(payload));
  const iv = input.iv ?? globalThis.crypto.getRandomValues(new Uint8Array(12));
  if (iv.length !== 12) throw new ReceiptError('DECRYPT');
  const ct = new Uint8Array(
    await subtle().encrypt(
      { name: 'AES-GCM', iv: buf(iv), additionalData: aad(id, payload.environment) },
      key,
      buf(utf8(JSON.stringify(payload))),
    ),
  );
  const entry: ReceiptEntry = {
    v: RECEIPT_VERSION,
    id,
    environment: payload.environment,
    iv: bytesToBase64Url(iv),
    ct: bytesToBase64Url(ct),
  };
  if (JSON.stringify(entry).length > RECEIPT_ENTRY_MAX_LENGTH) throw new ReceiptError('TOO_LARGE');
  return entry;
}

/** Strict parse of a KV value; null when it is not an entry (or too long). */
export function parseReceiptEntry(text: string): ReceiptEntry | null {
  if (text.length > RECEIPT_ENTRY_MAX_LENGTH) return null;
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const r = ReceiptEntrySchema.safeParse(json);
  return r.success ? r.data : null;
}

/**
 * Opens an entry with what the buyer typed (site side). Throws ReceiptError DECRYPT when any field
 * is wrong (the id would not match either) or the entry was tampered with, PAYLOAD when the
 * content does not parse or does not match the lookup.
 */
export async function openReceipt(
  entry: ReceiptEntry,
  input: { pepper: string; issuerRuc: string; lookup: ReceiptLookup },
): Promise<ReceiptPayload> {
  const { id, key } = await receiptKeys(input.pepper, input.issuerRuc, input.lookup);
  if (id !== entry.id) throw new ReceiptError('DECRYPT');
  const iv = base64UrlToBytes(entry.iv);
  const ct = base64UrlToBytes(entry.ct);
  if (iv?.length !== 12 || !ct || ct.length < 17) throw new ReceiptError('DECRYPT');
  let plain: ArrayBuffer;
  try {
    plain = await subtle().decrypt(
      { name: 'AES-GCM', iv: buf(iv), additionalData: aad(id, entry.environment) },
      key,
      buf(ct),
    );
  } catch {
    throw new ReceiptError('DECRYPT');
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plain));
  } catch {
    throw new ReceiptError('PAYLOAD');
  }
  const r = ReceiptPayloadSchema.safeParse(json);
  if (!r.success || r.data.environment !== entry.environment) throw new ReceiptError('PAYLOAD');
  const got = lookupOf(r.data);
  const l = input.lookup;
  const same =
    got.series === l.series &&
    got.number === l.number &&
    got.issueDate === l.issueDate &&
    got.totalCents === l.totalCents &&
    got.customerDocument === l.customerDocument;
  if (!same || r.data.issuer.ruc !== input.issuerRuc) throw new ReceiptError('PAYLOAD');
  return r.data;
}
