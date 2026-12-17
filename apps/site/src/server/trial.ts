import {
  type SignupInput,
  TRIAL_TOKEN_RE,
  type TrialConfirmDto,
  type TrialSignupDto,
} from '@alq/shared';

/**
 * F41 · instant trial: the site's server talks to the pool (`/api/v1/trial-signups`) through its
 * `app` subdomain with a secret. Without both variables nothing changes: Gafda opens the trial by
 * hand, as before. Used by `registro.ts` and by `POST /api/registro/confirmar`.
 */
export interface PoolEnv {
  /** `https://app.acadexy.app` (origin only). */
  POOL_API_URL?: string;
  /** Same value as TRIAL_SIGNUP_TOKEN of the API. Secret. */
  POOL_SIGNUP_TOKEN?: string;
}

type Fetch = typeof fetch;
const TIMEOUT_MS = 12_000;

function poolOf(env: PoolEnv): { origin: string; token: string } | null {
  const token = env.POOL_SIGNUP_TOKEN?.trim();
  const raw = env.POOL_API_URL?.trim();
  if (!token || !raw || !URL.canParse(raw)) return null;
  const { protocol, hostname, origin } = new URL(raw);
  const local = hostname === 'localhost' || hostname.endsWith('.localhost');
  // Never send the secret or personal data without TLS.
  return protocol === 'https:' || local ? { origin, token } : null;
}

interface PoolAnswer {
  status: number;
  code: string | null;
  body: Record<string, unknown>;
}

async function callPool(
  pool: { origin: string; token: string },
  path: string,
  body: object,
  doFetch: Fetch,
): Promise<PoolAnswer> {
  try {
    const res = await doFetch(`${pool.origin}/api/v1/trial-signups${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${pool.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return {
      status: res.status,
      code: typeof json.code === 'string' ? json.code : null,
      body: json,
    };
  } catch {
    return { status: 0, code: null, body: {} };
  }
}

export type TrialOutcome =
  /** Not configured, or not a trial. */
  | { kind: 'off' }
  | { kind: 'opened'; trial: TrialSignupDto }
  | { kind: 'taken' }
  | { kind: 'limited' }
  /** The pool did not open it: Gafda does, as before F41. */
  | { kind: 'manual' };

export async function openTrial(
  env: PoolEnv,
  signup: SignupInput,
  visitorIp: string | null,
  doFetch: Fetch,
): Promise<TrialOutcome> {
  const pool = poolOf(env);
  if (!pool || signup.startMode !== 'TRIAL') return { kind: 'off' };
  const res = await callPool(pool, '', { signup, ...(visitorIp ? { visitorIp } : {}) }, doFetch);
  if (res.status === 200 && typeof res.body.slug === 'string') {
    return { kind: 'opened', trial: res.body as unknown as TrialSignupDto };
  }
  if (res.code === 'SUBDOMAIN_TAKEN') return { kind: 'taken' };
  if (res.status === 429) return { kind: 'limited' };
  return { kind: 'manual' };
}

function reply(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

const MAX_BYTES = 1_024;

/** `POST /api/registro/confirmar` `{ token }`: the button of the page the email links to. */
export async function handleConfirm(
  request: Request,
  env: PoolEnv & { ALLOWED_ORIGINS?: string },
  doFetch: Fetch = fetch,
): Promise<Response> {
  const fail = (status: number, code: string, message: string) =>
    reply(status, { ok: false, code, message });
  if (request.method !== 'POST') return fail(405, 'METHOD', 'Método no permitido.');
  const pool = poolOf(env);
  if (!pool || !env.ALLOWED_ORIGINS) {
    return fail(503, 'OFF', 'No está disponible en este momento. Escríbenos por WhatsApp.');
  }
  const origins = env.ALLOWED_ORIGINS.split(',').map((o) => o.trim());
  if (!origins.includes(request.headers.get('Origin') ?? '')) {
    return fail(403, 'ORIGIN', 'Origen no permitido.');
  }
  if (!(request.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) {
    return fail(415, 'TYPE', 'Formato no admitido.');
  }
  const raw = await request.arrayBuffer();
  let token: unknown;
  try {
    if (raw.byteLength > MAX_BYTES) throw new Error();
    token = (JSON.parse(new TextDecoder().decode(raw)) as { token?: unknown }).token;
  } catch {
    token = null;
  }
  const invalid = () =>
    fail(400, 'INVALID', 'El enlace no es válido o ya venció. Vuelve a registrar tu academia.');
  if (typeof token !== 'string' || !TRIAL_TOKEN_RE.test(token)) return invalid();

  const visitorIp = request.headers.get('CF-Connecting-IP');
  const res = await callPool(
    pool,
    '/confirm',
    { token, ...(visitorIp ? { visitorIp } : {}) },
    doFetch,
  );
  console.log(`registro/confirmar: pool=${res.status} ${res.code ?? ''}`.trim());
  if (res.code === 'INVALID_SIGNUP_TOKEN') return invalid();
  if (res.status === 429) {
    return fail(429, 'LIMIT', 'Hiciste muchos intentos. Espera una hora y vuelve a probar.');
  }
  const dto = res.body as unknown as TrialConfirmDto;
  if (res.status !== 200 || typeof dto.url !== 'string') {
    return fail(502, 'POOL', 'No pudimos crear tu academia. Inténtalo de nuevo en un minuto.');
  }
  // The browser is sent there: it must be the academy, never another address.
  const safe =
    dto.passwordUrl === null ||
    (URL.canParse(dto.passwordUrl) && new URL(dto.passwordUrl).origin === new URL(dto.url).origin);
  if (!safe) return fail(502, 'POOL', 'No pudimos crear tu academia. Escríbenos por WhatsApp.');
  return reply(200, { ok: true, url: dto.url, passwordUrl: dto.passwordUrl });
}

/** Pages Functions entry point (`functions/api/registro/confirmar.ts`). */
export const onRequest = ({
  request,
  env,
}: {
  request: Request;
  env: PoolEnv & { ALLOWED_ORIGINS?: string };
}) => handleConfirm(request, env);
