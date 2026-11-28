import {
  INBOX_ACK_MAX_IDS,
  INBOX_ENVELOPE_MAX_LENGTH,
  INBOX_KEY_PREFIX,
  INBOX_PULL_MAX_ITEMS,
  INBOX_TOKEN_RE,
  type InboxPullAnswer,
  inboxKvKey,
} from '@alq/shared';

/**
 * B31 (decision 65) · `GET` / `DELETE /api/panel/registros`, a Cloudflare Pages Function
 * (`functions/api/panel/registros.ts` re-exports this module). Only the Panel Acadexy calls it,
 * server to server, with `Authorization: Bearer <pull token>`; the site keeps only the SHA-256 of
 * that token (`PANEL_INBOX_TOKEN_SHA256`). GET answers up to 20 sealed envelopes (ciphertext:
 * this function cannot read them); DELETE acknowledges ids the panel already saved. The WAF rate
 * limit rule `registro` covers this path too. No CORS, no cache, no personal data in logs.
 */
export interface PanelInboxEnv {
  SIGNUP_INBOX_KV?: {
    list(options: { prefix: string; limit: number }): Promise<{
      keys: { name: string }[];
      list_complete: boolean;
    }>;
    get(key: string): Promise<string | null>;
    delete(key: string): Promise<void>;
  };
  /** Lowercase hex SHA-256 of the pull token (64 chars). */
  PANEL_INBOX_TOKEN_SHA256?: string;
}

const HASH_RE = /^[0-9a-f]{64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ACK_MAX_BYTES = 4096;

function reply(status: number, body: Record<string, unknown> | null, extra: HeadersInit = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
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

async function authorized(request: Request, expected: string): Promise<boolean> {
  const header = request.headers.get('Authorization') ?? '';
  const m = /^Bearer ([A-Za-z0-9_-]{1,128})$/.exec(header);
  // Hash whatever came (same work for a wrong token of any shape), then compare digests.
  const got = await sha256Hex(m?.[1] ?? header);
  return sameDigest(got, expected) && m !== null && INBOX_TOKEN_RE.test(m[1] ?? '');
}

async function pull(kv: NonNullable<PanelInboxEnv['SIGNUP_INBOX_KV']>): Promise<Response> {
  const listed = await kv.list({ prefix: INBOX_KEY_PREFIX, limit: INBOX_PULL_MAX_ITEMS + 1 });
  const names = listed.keys
    .map((k) => k.name)
    .filter((n) => UUID_RE.test(n.slice(INBOX_KEY_PREFIX.length)));
  const items: InboxPullAnswer['items'] = [];
  for (const name of names.slice(0, INBOX_PULL_MAX_ITEMS)) {
    const value = await kv.get(name);
    // Expired between list and get, or not something this site wrote: skip it.
    if (value === null || value.length > INBOX_ENVELOPE_MAX_LENGTH) continue;
    items.push({ id: name.slice(INBOX_KEY_PREFIX.length), envelope: value });
  }
  const more = !listed.list_complete || names.length > INBOX_PULL_MAX_ITEMS;
  console.log(`panel-registros: pull items=${items.length} more=${more}`);
  const body: InboxPullAnswer = { ok: true, items, more };
  return reply(200, { ...body });
}

async function acknowledge(
  request: Request,
  kv: NonNullable<PanelInboxEnv['SIGNUP_INBOX_KV']>,
): Promise<Response> {
  if (!(request.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) {
    return fail(415, 'Formato no admitido.');
  }
  const buf = await request.arrayBuffer();
  if (buf.byteLength > ACK_MAX_BYTES) return fail(413, 'Demasiados datos.');
  let ids: unknown;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(buf)) as { ids?: unknown };
    ids = parsed?.ids;
  } catch {
    return fail(400, 'No pudimos leer los datos.');
  }
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > INBOX_ACK_MAX_IDS ||
    !ids.every((id) => typeof id === 'string' && UUID_RE.test(id))
  ) {
    return fail(400, 'Lista de códigos no válida.');
  }
  const unique = [...new Set(ids as string[])];
  for (const id of unique) await kv.delete(inboxKvKey(id));
  console.log(`panel-registros: ack deleted=${unique.length}`);
  return reply(200, { ok: true, deleted: unique.length });
}

export async function handlePanelInbox(request: Request, env: PanelInboxEnv): Promise<Response> {
  const kv = env.SIGNUP_INBOX_KV;
  const expected = env.PANEL_INBOX_TOKEN_SHA256?.trim().toLowerCase() ?? '';
  // Not configured: behave as if the route did not exist.
  if (!kv || !HASH_RE.test(expected)) return fail(404, 'No encontrado.');
  if (request.method !== 'GET' && request.method !== 'DELETE') {
    return fail(405, 'Método no permitido.', { Allow: 'GET, DELETE' });
  }
  // Server to server only: a browser page (any Origin) never gets an answer.
  if (request.headers.has('Origin')) return fail(403, 'Origen no permitido.');
  if (!(await authorized(request, expected))) {
    console.log('panel-registros: unauthorized');
    return fail(401, 'No autorizado.', { 'WWW-Authenticate': 'Bearer' });
  }
  try {
    return request.method === 'GET' ? await pull(kv) : await acknowledge(request, kv);
  } catch {
    console.log('panel-registros: kv error');
    return fail(503, 'Bandeja no disponible.');
  }
}

/** Pages Functions entry point (`functions/api/panel/registros.ts`). */
export const onRequest = ({ request, env }: { request: Request; env: PanelInboxEnv }) =>
  handlePanelInbox(request, env);
