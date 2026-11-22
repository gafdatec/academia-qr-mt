import { z } from 'zod';
import { IsoDateSchema } from './dates.js';
import { base64UrlToBytes, bytesToBase64Url } from './qr.js';

/**
 * Subscription license signed by GafdaTec (B17, decision 36):
 *   `ALQL1.<payload JSON as base64url>.<Ed25519 signature base64url, 86 chars>`
 * The signature covers `ALQL1.<payload b64url>`. The private key never leaves GafdaTec's PC
 * (`scripts/license/issue-license.mjs`); each installation only has the public key
 * (`LICENSE_PUBLIC_KEY`) and its own `INSTANCE_ID`.
 */
export const LICENSE_PREFIX = 'ALQL1';
/** Generous cap for request bodies (a real token is ~600 characters). */
export const LICENSE_MAX_LENGTH = 4_000;

export const SUBSCRIPTION_PLANS = ['BASIC', 'STANDARD', 'MULTISITE'] as const;
export type SubscriptionPlan = (typeof SUBSCRIPTION_PLANS)[number];

export const LICENSE_PERIODS = ['MONTHLY', 'ANNUAL'] as const;
export type LicensePeriod = (typeof LICENSE_PERIODS)[number];

/** Who pays (decision 38): it must equal the document of the academy legal profile. */
export const CUSTOMER_DOCUMENT_TYPES = ['DNI', 'CE', 'RUC'] as const;
export type CustomerDocumentType = (typeof CUSTOMER_DOCUMENT_TYPES)[number];

export const INSTANCE_ID_RE = /^[a-z0-9][a-z0-9-]{1,62}$/;
export const LICENSE_GRACE_DAYS_DEFAULT = 7;

export const LicensePayloadSchema = z
  .object({
    v: z.literal(1),
    licenseId: z.uuid(),
    instanceId: z.string().regex(INSTANCE_ID_RE),
    academyName: z.string().trim().min(2).max(160),
    plan: z.enum(SUBSCRIPTION_PLANS),
    studentLimit: z.int().min(1).max(1_000_000).nullable(),
    period: z.enum(LICENSE_PERIODS),
    startsAt: IsoDateSchema,
    paidUntil: IsoDateSchema,
    graceDays: z.int().min(0).max(30),
    issuedAt: z.iso.datetime({ offset: true }),
    customerDocument: z
      .object({
        type: z.enum(CUSTOMER_DOCUMENT_TYPES),
        number: z.string().regex(/^[0-9A-Z]{8,12}$/),
      })
      .strict(),
  })
  .strict()
  .refine((p) => p.startsAt <= p.paidUntil, {
    path: ['paidUntil'],
    message: 'must be on or after startsAt',
  });
export type LicensePayload = z.output<typeof LicensePayloadSchema>;

export interface ParsedLicense {
  payload: LicensePayload;
  /** Signed text (everything before the last dot). */
  message: string;
  signature: Uint8Array;
}

const TOKEN_RE = /^ALQL1\.([A-Za-z0-9_-]{20,3800})\.([A-Za-z0-9_-]{86})$/;

/** The exact text that is signed: `ALQL1.<payload b64url>`. */
export function licenseSigningMessage(payload: LicensePayload): string {
  const json = JSON.stringify(payload);
  return `${LICENSE_PREFIX}.${bytesToBase64Url(new TextEncoder().encode(json))}`;
}

export function formatLicense(payload: LicensePayload, signature: string): string {
  return `${licenseSigningMessage(payload)}.${signature}`;
}

/** Strict parse (surrounding whitespace ignored); null when it is not a well-formed ALQL1 token. */
export function parseLicense(text: string): ParsedLicense | null {
  const m = TOKEN_RE.exec(text.trim());
  if (!m) return null;
  const [, body = '', sig64 = ''] = m;
  const bytes = base64UrlToBytes(body);
  const signature = base64UrlToBytes(sig64);
  if (!bytes || signature?.length !== 64) return null;
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  const result = LicensePayloadSchema.safeParse(json);
  if (!result.success) return null;
  return { payload: result.data, message: `${LICENSE_PREFIX}.${body}`, signature };
}

/**
 * Verifies the Ed25519 signature with the raw public key (32 bytes, base64url) through
 * WebCrypto (Node ≥ 22 and current browsers). Returns false (never throws) on any failure.
 */
export async function verifyLicenseSignature(
  license: ParsedLicense,
  publicKey: string,
): Promise<boolean> {
  try {
    const raw = base64UrlToBytes(publicKey);
    if (raw?.length !== 32) return false;
    const subtle = globalThis.crypto.subtle;
    const key = await subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
    return await subtle.verify(
      { name: 'Ed25519' },
      key,
      license.signature,
      new TextEncoder().encode(license.message),
    );
  } catch {
    return false;
  }
}
