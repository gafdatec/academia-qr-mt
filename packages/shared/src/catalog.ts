import { z } from 'zod';
import { IsoDateSchema } from './dates.js';
import { LICENSE_PERIODS, SUBSCRIPTION_PLANS } from './license.js';
import { centsToMoney } from './money.js';
import { base64UrlToBytes, bytesToBase64Url } from './qr.js';
import { IGV_PERCENT, PLAN_CATALOG, type PlanCatalogEntry, TRIAL_PLAN } from './subscription.js';

/**
 * B30 (decision 64) · ACAT1 signed catalog, defined by the Panel Acadexy (PB4, `@acp/contracts`
 * 1.1.0 `catalog.ts`; its CI job `contracts` compares this copy). The panel signs it with the SAME
 * Ed25519 key as ALQL1 licenses and publishes it to Cloudflare KV; the site (`/api/catalogo`) and
 * every installation verify it with `LICENSE_PUBLIC_KEY` and fall back to PLAN_CATALOG.
 *   `ACAT1.<payload JSON as base64url>.<Ed25519 signature base64url, 86 chars>`
 * The prefix keeps a catalog from ever being read as a license and vice versa.
 * Prices are integer cents: BEFORE IGV when `pricesIncludeIgv` is false (contract 1.1.0–1.4.0) and
 * the TOTAL the academy pays, IGV included, when it is true (contract 1.5.0, PB13: the panel always
 * publishes totals; B36 copies it). `prices` lists, per period, the price in force on
 * `issuedAt` (Lima) and any scheduled one: a reader picks the row whose range contains its date.
 * Readers must refuse a `catalogVersion` lower than the last one they accepted (no rollback).
 */
export const CATALOG_PREFIX = 'ACAT1';
export const CATALOG_MAX_LENGTH = 16_000;
/** Highest student limit a plan can have (a null limit means "no limit"). */
export const STUDENT_LIMIT_MAX = 100_000;

export const CatalogPriceSchema = z
  .object({
    period: z.enum(LICENSE_PERIODS),
    amountCents: z.int().min(1).max(100_000_000),
    validFrom: IsoDateSchema,
    validTo: IsoDateSchema.nullable(),
  })
  .strict()
  .refine((p) => p.validTo === null || p.validFrom < p.validTo, {
    path: ['validTo'],
    message: 'must be after validFrom',
  });

export const CatalogPlanSchema = z
  .object({
    plan: z.enum(SUBSCRIPTION_PLANS),
    name: z.string().trim().min(2).max(40),
    studentLimit: z.int().min(1).max(STUDENT_LIMIT_MAX).nullable(),
    prices: z.array(CatalogPriceSchema).min(1).max(24),
  })
  .strict();

/**
 * Contract 1.5.0 · a public offer of Gafda published WITH the catalog (today only "Academias
 * Fundadoras", user 08-dic-2026): `slots` places, `taken` of them already given (counted by the
 * panel from the real promotions, never typed by hand), the price of every plan and period WITH IGV
 * and how many months it lasts for each academy. Readers show it only while `taken < slots`;
 * without a signed catalog there is no offer (the counter is never invented).
 */
export const CATALOG_OFFER_CODES = ['FOUNDERS'] as const;
export const CATALOG_OFFER_SLOTS_MAX = 1000;

export const CatalogOfferPriceSchema = z
  .object({
    plan: z.enum(SUBSCRIPTION_PLANS),
    period: z.enum(LICENSE_PERIODS),
    amountCents: z.int().min(1).max(100_000_000),
  })
  .strict();

export const CatalogOfferSchema = z
  .object({
    code: z.enum(CATALOG_OFFER_CODES),
    label: z.string().trim().min(3).max(60),
    slots: z.int().min(1).max(CATALOG_OFFER_SLOTS_MAX),
    taken: z.int().min(0).max(CATALOG_OFFER_SLOTS_MAX),
    months: z.int().min(1).max(36),
    prices: z
      .array(CatalogOfferPriceSchema)
      .length(SUBSCRIPTION_PLANS.length * LICENSE_PERIODS.length),
  })
  .strict()
  .refine((o) => o.taken <= o.slots, { path: ['taken'], message: 'must not exceed slots' })
  .refine(
    (o) =>
      SUBSCRIPTION_PLANS.every((plan) =>
        LICENSE_PERIODS.every(
          (period) => o.prices.filter((p) => p.plan === plan && p.period === period).length === 1,
        ),
      ),
    { path: ['prices'], message: 'must have one price per plan and period' },
  );
export type CatalogOffer = z.output<typeof CatalogOfferSchema>;

export const CatalogPayloadSchema = z
  .object({
    v: z.literal(1),
    catalogVersion: z.int().min(1).max(1_000_000_000),
    issuedAt: z.iso.datetime({ offset: true }),
    currency: z.literal('PEN'),
    pricesIncludeIgv: z.boolean(),
    igvPercent: z.literal(IGV_PERCENT),
    plans: z.array(CatalogPlanSchema).length(SUBSCRIPTION_PLANS.length),
    /** 1.5.0: the public offer in force (absent = none). */
    offer: CatalogOfferSchema.optional(),
  })
  .strict()
  .refine(
    (c) =>
      SUBSCRIPTION_PLANS.every((code, i) => c.plans[i]?.plan === code) &&
      c.plans.every((p) =>
        LICENSE_PERIODS.every((period) => p.prices.some((x) => x.period === period)),
      ),
    { path: ['plans'], message: 'must list every plan, in catalog order, with every period' },
  );
export type CatalogPayload = z.output<typeof CatalogPayloadSchema>;
export type CatalogPrice = z.output<typeof CatalogPriceSchema>;

export interface ParsedCatalog {
  payload: CatalogPayload;
  /** Signed text (everything before the last dot). */
  message: string;
  signature: Uint8Array;
}

const TOKEN_RE = /^ACAT1\.([A-Za-z0-9_-]{20,15800})\.([A-Za-z0-9_-]{86})$/;

/** The exact text that is signed: `ACAT1.<payload b64url>` (JSON key order = schema order). */
export function catalogSigningMessage(payload: CatalogPayload): string {
  const json = JSON.stringify(payload);
  return `${CATALOG_PREFIX}.${bytesToBase64Url(new TextEncoder().encode(json))}`;
}

export function formatCatalog(payload: CatalogPayload, signature: string): string {
  return `${catalogSigningMessage(payload)}.${signature}`;
}

/** Strict parse; null when it is not a well-formed ACAT1 token. */
export function parseCatalog(text: string): ParsedCatalog | null {
  if (text.length > CATALOG_MAX_LENGTH) return null;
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
  const result = CatalogPayloadSchema.safeParse(json);
  if (!result.success) return null;
  return { payload: result.data, message: `${CATALOG_PREFIX}.${body}`, signature };
}

/** Ed25519 check with the raw public key (32 bytes, base64url). Never throws. */
export async function verifyCatalogSignature(
  catalog: ParsedCatalog,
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
      catalog.signature,
      new TextEncoder().encode(catalog.message),
    );
  } catch {
    return false;
  }
}

/** Price of a period on the Lima date `day` (`YYYY-MM-DD`), or null if none covers it. */
export function catalogPriceOn(
  prices: readonly CatalogPrice[],
  period: CatalogPrice['period'],
  day: string,
): CatalogPrice | null {
  return (
    prices.find(
      (p) => p.period === period && p.validFrom <= day && (p.validTo === null || day < p.validTo),
    ) ?? null
  );
}

// --- academia-qr helpers (not part of the contract) ---------------------------------------------

/** Outcome of the daily download (B30); stored in `plan_catalog_state.last_result`. */
export const CATALOG_REFRESH_RESULTS = [
  'ACCEPTED',
  'UNCHANGED',
  'OLDER',
  'INVALID',
  'UNAVAILABLE',
  'DISABLED',
] as const;
export type CatalogRefreshResultCode = (typeof CATALOG_REFRESH_RESULTS)[number];

export interface CatalogRefreshResult {
  result: CatalogRefreshResultCode;
  /** Version in force after the check (null = built-in catalog). */
  catalogVersion: number | null;
}

/** A price change already published but not in force yet (shown as "Desde el …"). */
export interface ScheduledPriceDto {
  plan: (typeof SUBSCRIPTION_PLANS)[number];
  period: CatalogPrice['period'];
  /** `numeric(10,2)` string WITH IGV, like PLAN_CATALOG (B36). */
  price: string;
  validFrom: string;
}

/**
 * B36 · a catalog price as the total WITH IGV: a catalog of the panel before PB13 (`pricesIncludeIgv`
 * false) carries the value before IGV, which the panel's receipt raised with IGV 18 % half up on
 * the cent (`amount + (amount × 18 + 50) div 100`), so the reader shows what the academy paid.
 */
export function catalogTotalCents(
  payload: Pick<CatalogPayload, 'pricesIncludeIgv'>,
  amountCents: number,
): number {
  return payload.pricesIncludeIgv
    ? amountCents
    : amountCents + Math.floor((amountCents * IGV_PERCENT + 50) / 100);
}

/**
 * Catalog in force on the Lima date `day`, in the PLAN_CATALOG shape (money strings WITH IGV). A
 * plan or period without a price that day keeps the built-in value, so a reader always has every
 * plan.
 */
export function catalogEntriesOn(payload: CatalogPayload, day: string): PlanCatalogEntry[] {
  return PLAN_CATALOG.map((builtIn) => {
    const p = payload.plans.find((x) => x.plan === builtIn.plan);
    if (!p) return builtIn;
    const monthly = catalogPriceOn(p.prices, 'MONTHLY', day);
    const annual = catalogPriceOn(p.prices, 'ANNUAL', day);
    return {
      plan: builtIn.plan,
      name: p.name,
      studentLimit: p.studentLimit,
      monthlyPrice: monthly
        ? centsToMoney(catalogTotalCents(payload, monthly.amountCents))
        : builtIn.monthlyPrice,
      annualPrice: annual
        ? centsToMoney(catalogTotalCents(payload, annual.amountCents))
        : builtIn.annualPrice,
    };
  });
}

/** Published changes that start after `day`, earliest first. */
export function scheduledPricesAfter(payload: CatalogPayload, day: string): ScheduledPriceDto[] {
  return payload.plans
    .flatMap((p) =>
      p.prices
        .filter((x) => x.validFrom > day)
        .map((x) => ({
          plan: p.plan,
          period: x.period,
          price: centsToMoney(catalogTotalCents(payload, x.amountCents)),
          validFrom: x.validFrom,
        })),
    )
    .sort((a, b) => a.validFrom.localeCompare(b.validFrom));
}

/** Student limit of the free trial: the Básico limit of the catalog (decisions 52 + 64). */
export function catalogTrialLimit(payload: CatalogPayload): number | null {
  return payload.plans.find((p) => p.plan === TRIAL_PLAN)?.studentLimit ?? null;
}

/** B36 · the offer as the site shows it (money strings WITH IGV), only while slots are left. */
export interface CatalogOfferDto {
  code: CatalogOffer['code'];
  label: string;
  slots: number;
  taken: number;
  remaining: number;
  months: number;
  /** In catalog order: the offer price of every plan, monthly and annual. */
  prices: {
    plan: (typeof SUBSCRIPTION_PLANS)[number];
    monthlyPrice: string;
    annualPrice: string;
  }[];
}

/** The signed offer, or null when there is none or every slot is taken (never invented). */
export function catalogOfferOf(payload: CatalogPayload): CatalogOfferDto | null {
  const o = payload.offer;
  if (!o || o.taken >= o.slots) return null;
  const price = (plan: (typeof SUBSCRIPTION_PLANS)[number], period: CatalogPrice['period']) =>
    centsToMoney(
      catalogTotalCents(
        payload,
        o.prices.find((p) => p.plan === plan && p.period === period)?.amountCents ?? 0,
      ),
    );
  return {
    code: o.code,
    label: o.label,
    slots: o.slots,
    taken: o.taken,
    remaining: o.slots - o.taken,
    months: o.months,
    prices: SUBSCRIPTION_PLANS.map((plan) => ({
      plan,
      monthlyPrice: price(plan, 'MONTHLY'),
      annualPrice: price(plan, 'ANNUAL'),
    })),
  };
}
