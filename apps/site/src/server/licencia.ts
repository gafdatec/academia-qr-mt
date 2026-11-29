import {
  INSTANCE_ID_RE,
  LICENSE_ACK_MAX_BYTES,
  LICENSE_DELIVERY_TOKEN_RE,
  LICENSE_DELIVERY_VERSION,
  type LicenseAckRecord,
  LicenseAckSchema,
  licenseAckKvKey,
  licenseDeliveryKvKey,
  parseLicenseAckRecord,
  parseLicenseDeliveryEntry,
} from '@alq/shared';

/**
 * B32 (decision 66) · `GET` / `POST /api/licencia?instance=<INSTANCE_ID>`, a Cloudflare Pages
 * Function (`functions/api/licencia.ts` re-exports this module). Only an academy installation calls
 * it, server to server, with `Authorization: Bearer <LICENSE_DELIVERY_TOKEN>`. GET answers the
 * license the Panel Acadexy sealed for that installation (ciphertext: this function cannot read
 * it); POST stores what the installation did with it, for the panel. The token is checked against
 * the SHA-256 the panel wrote next to the envelope, in constant time. No CORS, no cache, no
 * personal data in logs. The WAF rate limit rule `registro` covers this path too.
 */
export interface LicenseDeliveryEnv {
  LICENSE_KV?: {
    get(key: string): Promise<string | null>;
    put(key: string, value: string): Promise<void>;
  };
}

function reply(status: number, body: Record<string, unknown>, extra: HeadersInit = {}) {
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

const fail = (status: number, message: string, extra: HeadersInit = {}) =>
  reply(status, { ok: false, message }, extra);

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time comparison of two equal-length hex digests. */
function sameDigest(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Hashes whatever came (same work for any shape), then compares with the stored digest. */
async function authorized(request: Request, expected: string): Promise<boolean> {
  const header = request.headers.get('Authorization') ?? '';
  const m = /^Bearer ([A-Za-z0-9_-]{1,128})$/.exec(header);
  const got = await sha256Hex(m?.[1] ?? header);
  return sameDigest(got, expected) && m !== null && LICENSE_DELIVERY_TOKEN_RE.test(m[1] ?? '');
}

async function acknowledge(
  request: Request,
  kv: NonNullable<LicenseDeliveryEnv['LICENSE_KV']>,
  instanceId: string,
  licenseId: string,
  now: Date,
): Promise<Response> {
  if (!(request.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) {
    return fail(415, 'Formato no admitido.');
  }
  const buf = await request.arrayBuffer();
  if (buf.byteLength > LICENSE_ACK_MAX_BYTES) return fail(413, 'Demasiados datos.');
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(buf));
  } catch {
    return fail(400, 'No pudimos leer los datos.');
  }
  const ack = LicenseAckSchema.safeParse(json);
  if (!ack.success) return fail(400, 'Respuesta no válida.');
  // Only an answer about the license in KV right now (an older one was already replaced).
  if (ack.data.licenseId !== licenseId) return fail(409, 'Esa licencia ya fue reemplazada.');
  const key = licenseAckKvKey(instanceId);
  const previous = parseLicenseAckRecord((await kv.get(key)) ?? '');
  if (
    previous?.licenseId === ack.data.licenseId &&
    previous.result === ack.data.result &&
    previous.code === ack.data.code
  ) {
    return reply(200, { ok: true, stored: false });
  }
  const record: LicenseAckRecord = {
    v: LICENSE_DELIVERY_VERSION,
    ...ack.data,
    at: now.toISOString(),
  };
  await kv.put(key, JSON.stringify(record));
  console.log(`licencia: ack ${ack.data.result}`);
  return reply(200, { ok: true, stored: true });
}

export async function handleLicenseDelivery(
  request: Request,
  env: LicenseDeliveryEnv,
  now: Date = new Date(),
): Promise<Response> {
  const kv = env.LICENSE_KV;
  // Not configured: behave as if the route did not exist.
  if (!kv) return fail(404, 'No encontrado.');
  if (request.method !== 'GET' && request.method !== 'POST') {
    return fail(405, 'Método no permitido.', { Allow: 'GET, POST' });
  }
  // Server to server only: a browser page (any Origin) never gets an answer.
  if (request.headers.has('Origin')) return fail(403, 'Origen no permitido.');
  const instanceId = new URL(request.url).searchParams.get('instance') ?? '';
  if (!INSTANCE_ID_RE.test(instanceId)) return fail(400, 'Instalación no válida.');
  try {
    const entry = parseLicenseDeliveryEntry((await kv.get(licenseDeliveryKvKey(instanceId))) ?? '');
    if (!entry || entry.envelope.instanceId !== instanceId) {
      await sha256Hex(request.headers.get('Authorization') ?? '');
      return fail(404, 'Sin licencia publicada.');
    }
    if (!(await authorized(request, entry.tokenSha256))) {
      console.log('licencia: unauthorized');
      return fail(401, 'No autorizado.', { 'WWW-Authenticate': 'Bearer' });
    }
    if (request.method === 'POST') {
      return await acknowledge(request, kv, instanceId, entry.envelope.licenseId, now);
    }
    console.log('licencia: pull ok');
    return reply(200, { ok: true, envelope: entry.envelope });
  } catch {
    console.log('licencia: kv error');
    return fail(503, 'Licencias no disponibles.');
  }
}

/** Pages Functions entry point (`functions/api/licencia.ts`). */
export const onRequest = ({ request, env }: { request: Request; env: LicenseDeliveryEnv }) =>
  handleLicenseDelivery(request, env);
