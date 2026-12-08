import {
  type CatalogOfferDto,
  type CatalogPayload,
  catalogEntriesOn,
  catalogOfferOf,
  catalogTrialLimit,
  limaToday,
  type PlanCatalogEntry,
  parseCatalog,
  type ScheduledPriceDto,
  scheduledPricesAfter,
  TRIAL_STUDENT_LIMIT,
  verifyCatalogSignature,
} from '@alq/shared';

/**
 * B30 (decision 64) · `GET /api/catalogo`, a Cloudflare Pages Function
 * (`functions/api/catalogo.ts` re-exports this module). Reads the ACAT1 catalog that the Panel
 * Acadexy uploads to KV, checks its signature with LICENSE_PUBLIC_KEY and answers the plans in
 * force today (Lima) plus the scheduled changes. The site uses them instead of its built-in
 * prices; every installation downloads the same answer and checks the `token` again itself.
 */
export interface CatalogEnv {
  /** KV namespace bound to the Pages project as `CATALOG_KV`. */
  CATALOG_KV?: { get(key: string): Promise<string | null> };
  /** Gafda's license public key (raw Ed25519, base64url) — the same as every installation. */
  LICENSE_PUBLIC_KEY?: string;
  /** Key written by the panel (`CATALOG_KV_KEY`), default `catalog`. */
  CATALOG_KV_KEY?: string;
}

/** What the site and the installations receive. */
export interface CatalogAnswer {
  ok: true;
  catalogVersion: number;
  issuedAt: string;
  today: string;
  plans: PlanCatalogEntry[];
  scheduled: ScheduledPriceDto[];
  trialStudentLimit: number;
  /** B36: the signed offer while slots are left (real counter), else null. */
  offer: CatalogOfferDto | null;
  /** The signed text as published (installations verify it again). */
  token: string;
}

const KEY_RE = /^[a-z0-9][a-z0-9/_-]{0,63}$/;
const PUBLIC_KEY_RE = /^[A-Za-z0-9_-]{43}$/;

function reply(status: number, body: Record<string, unknown>, cache: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

/** Answer for a checked payload on the Lima date `today`. */
export function catalogAnswer(
  payload: CatalogPayload,
  token: string,
  today: string,
): CatalogAnswer {
  return {
    ok: true,
    catalogVersion: payload.catalogVersion,
    issuedAt: payload.issuedAt,
    today,
    plans: catalogEntriesOn(payload, today),
    scheduled: scheduledPricesAfter(payload, today),
    trialStudentLimit: catalogTrialLimit(payload) ?? TRIAL_STUDENT_LIMIT,
    offer: catalogOfferOf(payload),
    token,
  };
}

export async function handleCatalog(
  request: Request,
  env: CatalogEnv,
  now: Date = new Date(),
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const key = env.CATALOG_KV_KEY?.trim() || 'catalog';
  const publicKey = env.LICENSE_PUBLIC_KEY?.trim() ?? '';
  if (!env.CATALOG_KV || !KEY_RE.test(key) || !PUBLIC_KEY_RE.test(publicKey)) {
    console.log('catalogo: not configured');
    return reply(503, { ok: false, message: 'Catálogo no disponible.' }, 'no-store');
  }
  let token: string | null;
  try {
    token = await env.CATALOG_KV.get(key);
  } catch {
    return reply(503, { ok: false, message: 'Catálogo no disponible.' }, 'no-store');
  }
  // Nothing published yet: the site and the installations keep their built-in catalog.
  if (!token)
    return reply(404, { ok: false, message: 'Sin catálogo publicado.' }, 'public, max-age=60');
  const parsed = parseCatalog(token);
  if (!parsed || !(await verifyCatalogSignature(parsed, publicKey))) {
    console.log('catalogo: invalid signature or format');
    return reply(503, { ok: false, message: 'Catálogo no disponible.' }, 'no-store');
  }
  const body = catalogAnswer(parsed.payload, token.trim(), limaToday(now));
  // Five minutes: a publication reaches the site quickly and KV reads stay low.
  return reply(200, { ...body }, 'public, max-age=300');
}

/** Pages Functions entry point (`functions/api/catalogo.ts`). */
export const onRequest = ({ request, env }: { request: Request; env: CatalogEnv }) =>
  handleCatalog(request, env);
