import {
  openReceipt,
  PRODUCT,
  parseReceiptEntry,
  RECEIPT_ENVIRONMENTS,
  ReceiptError,
  type ReceiptLookup,
  ReceiptLookupSchema,
  type ReceiptPayload,
  receiptKeys,
  receiptKvKey,
} from '@alq/shared';

/**
 * B33 (decision 67) · `POST /api/comprobantes`, a Cloudflare Pages Function
 * (`functions/api/comprobantes.ts` re-exports this module). The buyer's web access to the
 * electronic invoices of Gafda for one year (SEE-Del contribuyente): the page sends the series and
 * number, the issue date, the total and the buyer's DNI/RUC/CE; this function derives the KV key
 * and the AES key with the secret RECEIPT_PEPPER (contract acadexy.receipt/1, sealed by the Panel
 * Acadexy) and answers the document and its files. Any wrong field gives the same 404 as a missing
 * document. Same-origin page only, no CORS, no cache, no personal data in logs. The WAF rate limit
 * rule must cover this path (brute force).
 */
export interface ReceiptLookupEnv {
  /** KV namespace `acadexy-receipts` (binding RECEIPT_KV), written only by the panel. */
  RECEIPT_KV?: { get(key: string): Promise<string | null> };
  /** Secret shared with the panel (`receipt:keygen`, 43 base64url characters). */
  RECEIPT_PEPPER?: string;
  /** Comma-separated origins, e.g. `https://acadexy.app,https://www.acadexy.app` (same as /api/registro). */
  ALLOWED_ORIGINS?: string;
}

/** The lookup JSON is tiny; anything bigger is not the page. */
export const RECEIPT_LOOKUP_MAX_BYTES = 1_024;

/** What the page receives: the sealed document without the version tag and the typed document. */
export type ReceiptAnswer = Omit<ReceiptPayload, 'v' | 'customerDocument'>;

function reply(status: number, body: Record<string, unknown>, extra: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...extra,
    },
  });
}

const fail = (status: number, message: string, extra: Record<string, unknown> = {}) =>
  reply(status, { ok: false, message, ...extra });

export const NOT_FOUND_MESSAGE =
  'No encontramos un comprobante con esos datos. Revisa la serie y el número, la fecha de emisión, el importe total y tu DNI o RUC.';
const UNAVAILABLE = 'La consulta de comprobantes no está disponible. Escríbenos por WhatsApp.';

async function readLookup(request: Request): Promise<ReceiptLookup | Response> {
  if (!(request.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) {
    return fail(415, 'Formato no admitido.');
  }
  if (Number(request.headers.get('Content-Length') ?? '0') > RECEIPT_LOOKUP_MAX_BYTES) {
    return fail(413, 'Demasiados datos.');
  }
  const buf = await request.arrayBuffer();
  if (buf.byteLength > RECEIPT_LOOKUP_MAX_BYTES) return fail(413, 'Demasiados datos.');
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(buf));
  } catch {
    return fail(400, 'No pudimos leer los datos.');
  }
  const parsed = ReceiptLookupSchema.safeParse(json);
  if (!parsed.success) {
    // Paths only: never echo the values back.
    const fields = [...new Set(parsed.error.issues.map((i) => i.path.join('.')))].slice(0, 10);
    return fail(400, 'Revisa los datos marcados.', { fields });
  }
  return parsed.data;
}

/** PRODUCTION first, then the beta copies (7 days, test documents). Null when none opens. */
async function findReceipt(
  kv: NonNullable<ReceiptLookupEnv['RECEIPT_KV']>,
  pepper: string,
  lookup: ReceiptLookup,
): Promise<ReceiptPayload | null> {
  const issuerRuc = PRODUCT.company.ruc;
  const { id } = await receiptKeys(pepper, issuerRuc, lookup);
  for (const environment of [...RECEIPT_ENVIRONMENTS].reverse()) {
    const entry = parseReceiptEntry((await kv.get(receiptKvKey(environment, id))) ?? '');
    if (!entry || entry.environment !== environment) continue;
    try {
      return await openReceipt(entry, { pepper, issuerRuc, lookup });
    } catch (error) {
      if (error instanceof ReceiptError && error.reason === 'PEPPER') throw error;
      console.log('comprobantes: unreadable entry');
    }
  }
  return null;
}

export async function handleReceiptLookup(
  request: Request,
  env: ReceiptLookupEnv,
): Promise<Response> {
  if (request.method !== 'POST') return fail(405, 'Método no permitido.', {});
  const kv = env.RECEIPT_KV;
  const pepper = env.RECEIPT_PEPPER?.trim() ?? '';
  const origins = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (!kv || !pepper || origins.length === 0) {
    console.error('comprobantes: not configured');
    return fail(503, UNAVAILABLE);
  }
  // Only the site's own page: a browser on another origin (or a script without Origin) gets 403.
  if (!origins.includes(request.headers.get('Origin') ?? '')) {
    return fail(403, 'Origen no permitido.');
  }
  const lookup = await readLookup(request);
  if (lookup instanceof Response) return lookup;
  let payload: ReceiptPayload | null;
  try {
    payload = await findReceipt(kv, pepper, lookup);
  } catch (error) {
    console.error(
      error instanceof ReceiptError ? 'comprobantes: bad pepper' : 'comprobantes: kv error',
    );
    return fail(503, UNAVAILABLE);
  }
  if (!payload) {
    console.log('comprobantes: not found');
    return fail(404, NOT_FOUND_MESSAGE);
  }
  const { v: _v, customerDocument: _doc, ...receipt } = payload;
  console.log(`comprobantes: found ${payload.environment}`);
  return reply(200, { ok: true, receipt });
}

/** Pages Functions entry point (`functions/api/comprobantes.ts`). */
export const onRequest = ({ request, env }: { request: Request; env: ReceiptLookupEnv }) =>
  handleReceiptLookup(request, env);
