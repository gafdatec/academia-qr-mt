import { z } from 'zod';
import { AcademyProfileInputSchema } from './academy-profile.js';

/**
 * PB14 (ADR-0001 §6, phase 7) · how the Panel Acadexy manages the academies of a pool. Contract
 * `acadexy.provisioning/1`, defined here and copied by the panel (`@acp/contracts` 1.6.0).
 *
 * Every request is signed with the panel's Ed25519 key; the pool only holds the PUBLIC key, so
 * nothing that leaks from the pool (variables, database, logs) lets anybody give orders to it.
 * Signed text: {@link provisioningMessage}. A signature is for one pool (audience), one route, one
 * body, five minutes and one use (nonce).
 */
export const PROVISIONING_VERSION = 'acadexy.provisioning/1';
export const PROVISIONING_PATH = '/api/v1/provisioning';
export const PROVISIONING_HEADERS = {
  timestamp: 'x-acadexy-timestamp',
  nonce: 'x-acadexy-nonce',
  signature: 'x-acadexy-signature',
} as const;
/** Clock difference accepted, both ways. */
export const PROVISIONING_WINDOW_SECONDS = 300;
/** 16 random bytes, base64url. */
export const PROVISIONING_NONCE_RE = /^[A-Za-z0-9_-]{22}$/;
/** Ed25519 signature (64 bytes), base64url. */
export const PROVISIONING_SIGNATURE_RE = /^[A-Za-z0-9_-]{86}$/;
/** Raw Ed25519 public key (32 bytes), base64url: `PROVISIONING_PUBLIC_KEY` of the pool. */
export const PROVISIONING_PUBLIC_KEY_RE = /^[A-Za-z0-9_-]{43}$/;
export const PROVISIONING_LOGO_MAX_BYTES = 512_000;
export const PROVISIONING_LOGO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** Link of the administrator's email to choose the password. */
export const ACCESS_LINK_TTL_HOURS = 72;

export interface ProvisioningRequest {
  /** Origin of the pool's service host, e.g. `https://app.acadexy.app`. */
  audience: string;
  method: string;
  /** Path and query exactly as sent. */
  path: string;
  /** Unix seconds. */
  timestamp: string;
  nonce: string;
  /** SHA-256 (hex) of the body bytes; of nothing when there is no body. */
  bodySha256: string;
}

export function provisioningMessage(r: ProvisioningRequest): string {
  return [
    PROVISIONING_VERSION,
    r.audience,
    r.method.toUpperCase(),
    r.path,
    r.timestamp,
    r.nonce,
    r.bodySha256,
  ].join('\n');
}

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const slug = z.string().regex(/^(?!.*--)[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/);

/** Paid add-ons (`academies.addons`). What each one switches on arrives with its own task. */
export const ADDON_KEYS = ['whatsappApi', 'paymentGateway'] as const;
export type AddonKey = (typeof ADDON_KEYS)[number];
export const AcademyAddonsSchema = z
  .object({ whatsappApi: z.boolean(), paymentGateway: z.boolean() })
  .strict();
export type AcademyAddons = z.output<typeof AcademyAddonsSchema>;

export const ProvisionedBrandSchema = z
  .object({
    name: text(2, 160),
    shortName: text(2, 40),
    initials: text(1, 3),
    subtitle: text(1, 60).nullable(),
    primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    province: text(2, 80),
    replyTo: z.email().max(160),
  })
  .strict();
export type ProvisionedBrand = z.output<typeof ProvisionedBrandSchema>;

/**
 * Everything the panel decides about an academy, always whole (the last one wins). The trial
 * clock belongs to the pool: it starts when the academy is created and no state moves it.
 */
export const ProvisionedStateSchema = z
  .object({
    status: z.enum(['TRIAL', 'ACTIVE', 'SUSPENDED']),
    plan: z.enum(['BASIC', 'STANDARD', 'MULTISITE']).nullable(),
    /** null = no limit (or no plan yet). */
    studentLimit: z.number().int().min(1).max(100_000).nullable(),
    paidUntil: z.iso.date().nullable(),
    addons: AcademyAddonsSchema,
    emailsEnabled: z.boolean(),
  })
  .strict()
  .superRefine((s, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    if ((s.plan === null) !== (s.paidUntil === null)) {
      issue('paidUntil', 'plan and paidUntil go together');
    }
    if (s.plan === null && s.studentLimit !== null) issue('studentLimit', 'needs a plan');
    if (s.status === 'TRIAL' && s.plan !== null) issue('plan', 'a trial has no plan');
    if (s.status === 'ACTIVE' && s.plan === null) issue('plan', 'an active academy has a plan');
  });
export type ProvisionedState = z.output<typeof ProvisionedStateSchema>;

/** `POST /provisioning/academies`. Repeating it (same id or same signup) creates nothing. */
export const ProvisionAcademySchema = z
  .object({
    academyId: z.uuid(),
    slug,
    /** `submissionId` of the signup it comes from: its pending trial, if any, is replaced. */
    signupId: z.uuid().nullable(),
    brand: ProvisionedBrandSchema,
    admin: z.object({ fullName: text(3, 120), email: z.email().max(160) }).strict(),
    profile: AcademyProfileInputSchema,
    state: ProvisionedStateSchema,
  })
  .strict();
export type ProvisionAcademy = z.output<typeof ProvisionAcademySchema>;

export const ProvisionedAcademySchema = ProvisionedBrandSchema.extend({
  id: z.uuid(),
  slug,
  // What an older row may lack: only the name is required in the pool.
  shortName: z.string().max(40).nullable(),
  initials: z.string().max(3).nullable(),
  subtitle: z.string().max(60).nullable(),
  primaryColor: z.string().max(7).nullable(),
  province: z.string().max(80).nullable(),
  replyTo: z.string().max(160).nullable(),
  hasLogo: z.boolean(),
  status: z.enum(['TRIAL', 'ACTIVE', 'SUSPENDED', 'DELETING']),
  plan: z.enum(['BASIC', 'STANDARD', 'MULTISITE']).nullable(),
  studentLimit: z.number().int().nullable(),
  paidUntil: z.iso.date().nullable(),
  trialEndsAt: z.iso.datetime({ offset: true }).nullable(),
  suspendedAt: z.iso.datetime({ offset: true }).nullable(),
  addons: AcademyAddonsSchema,
  emailsEnabled: z.boolean(),
  signupId: z.uuid().nullable(),
  students: z.number().int().min(0),
  createdAt: z.iso.datetime({ offset: true }),
});
/** `GET /provisioning/academies/:id`. No personal data of students, families or staff. */
export type ProvisionedAcademyDto = z.output<typeof ProvisionedAcademySchema>;

export const ProvisionedListSchema = z.object({ items: z.array(ProvisionedAcademySchema) });
export type ProvisionedListDto = z.output<typeof ProvisionedListSchema>;

export const ProvisionResultSchema = z.object({
  academy: ProvisionedAcademySchema,
  /** false: it already existed. */
  created: z.boolean(),
  /** The administrator was sent the link to choose the password. */
  accessEmailSent: z.boolean(),
});
export type ProvisionResultDto = z.output<typeof ProvisionResultSchema>;

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
/** Tables of a copy (trailer of the exported file): what the pool compares before deleting. */
export const AcademyCopySchema = z.record(
  z.string().regex(/^[a-z][a-z0-9_]{0,62}$/),
  z.object({ rows: z.number().int().min(0), sha256 }).strict(),
);
export type AcademyCopy = z.output<typeof AcademyCopySchema>;

/** `POST /provisioning/academies/:id/purge`: only an academy already marked for deletion. */
export const PurgeAcademySchema = z
  .object({
    /** Repeated on purpose: an id alone never deletes an academy. */
    slug,
    /** null = delete without a copy. */
    copy: AcademyCopySchema.nullable(),
  })
  .strict();
export type PurgeAcademy = z.output<typeof PurgeAcademySchema>;

export const PurgeResultSchema = z.object({ rows: z.number().int().min(0) });
export type PurgeResultDto = z.output<typeof PurgeResultSchema>;

/** `reason` of a 409 (problem+json extension). */
export const PROVISIONING_CONFLICTS = [
  'SLUG_TAKEN',
  'DELETING',
  'NOT_DELETING',
  'COPY_MISMATCH',
  'NO_ADMIN',
] as const;
export type ProvisioningConflict = (typeof PROVISIONING_CONFLICTS)[number];
