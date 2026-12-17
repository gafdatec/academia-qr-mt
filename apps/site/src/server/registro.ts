import {
  buildSignupDocument,
  INBOX_TTL_SECONDS,
  inboxKvKey,
  PRODUCT,
  SIGNUP_MAX_BYTES,
  type SignupInput,
  SignupInputSchema,
  sealInbox,
  signupFileName,
  signupSummary,
} from '@alq/shared';
import { openTrial, type PoolEnv } from './trial';

/**
 * B28 (decision 60) · `POST /api/registro`, a Cloudflare Pages Function (`functions/api/registro.ts`
 * re-exports this module). Validates the signup of the site, checks Turnstile and mails the
 * document to Gafda's inbox through Resend as `<academy-slug>.json`. No database, no logs with
 * personal data: only the submission id and the outcome.
 * B31 (decision 65) · when the inbox is configured it also seals the SAME document text with the
 * Panel Acadexy public key and stores it in KV for 7 days (`signup:<submissionId>`), so the panel
 * picks it up without opening the mail. The signup succeeds when at least one channel took it.
 * F41 · with the pool configured, a trial is opened at once (`trial.ts`); Gafda still gets the
 * signup by both channels, with the subdomain that was given. If the pool cannot open it, it is
 * handled by hand as before.
 */
export interface SignupEnv extends PoolEnv {
  RESEND_API_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  /** Comma-separated origins, e.g. `https://acadexy.app,https://www.acadexy.app`. */
  ALLOWED_ORIGINS?: string;
  SIGNUP_MAIL_FROM?: string;
  SIGNUP_MAIL_TO?: string;
  /** B31 · KV namespace `acadexy-inbox` (binding `SIGNUP_INBOX_KV`). Optional with the key. */
  SIGNUP_INBOX_KV?: {
    put(key: string, value: string, options: { expirationTtl: number }): Promise<void>;
  };
  /** B31 · Panel Acadexy inbox public key (raw P-256, base64url, 87 chars). Not secret. */
  INBOX_PUBLIC_KEY?: string;
}

type InboxOutcome = 'ok' | 'off' | 'misconfigured' | 'fail';

/** Seals the document text for the panel and stores it; never throws, never logs the data. */
async function storeInInbox(
  env: SignupEnv,
  id: string,
  text: string,
  now: Date,
): Promise<InboxOutcome> {
  const kv = env.SIGNUP_INBOX_KV;
  const key = env.INBOX_PUBLIC_KEY?.trim();
  if (!kv && !key) return 'off';
  if (!kv || !key) return 'misconfigured';
  try {
    const envelope = await sealInbox({
      plaintext: text,
      recipientPublicKey: key,
      id,
      createdAt: now,
    });
    await kv.put(inboxKvKey(envelope.id), JSON.stringify(envelope), {
      expirationTtl: INBOX_TTL_SECONDS,
    });
    return 'ok';
  } catch {
    return 'fail';
  }
}

type Fetch = typeof fetch;

const REQUIRED = [
  'RESEND_API_KEY',
  'TURNSTILE_SECRET_KEY',
  'ALLOWED_ORIGINS',
  'SIGNUP_MAIL_FROM',
  'SIGNUP_MAIL_TO',
] as const;
const TURNSTILE_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const RESEND_URL = 'https://api.resend.com/emails';
export const TURNSTILE_ACTION = 'signup';
/** First line of Gafda's mail: nobody has to create this one. */
const TRIAL_NOTE = 'PRUEBA AUTOMÁTICA: se crea sola cuando confirme su correo. Dirección: ';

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

const fail = (status: number, message: string, extra: Record<string, unknown> = {}) =>
  reply(status, { ok: false, message, ...extra });

/** Base64 of a UTF-8 string, without Node's Buffer (Workers runtime). */
function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

async function readBody(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (declared > SIGNUP_MAX_BYTES) return null;
  const buf = await request.arrayBuffer();
  if (buf.byteLength > SIGNUP_MAX_BYTES) return null;
  return new TextDecoder().decode(buf);
}

async function turnstileOk(
  token: unknown,
  env: SignupEnv,
  request: Request,
  origins: string[],
  doFetch: Fetch,
): Promise<boolean> {
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) return false;
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET_KEY ?? '');
  form.append('response', token);
  const ip = request.headers.get('CF-Connecting-IP');
  if (ip) form.append('remoteip', ip);
  try {
    const res = await doFetch(TURNSTILE_URL, { method: 'POST', body: form });
    const out = (await res.json()) as { success?: boolean; action?: string; hostname?: string };
    const hosts = origins.map((o) => new URL(o).hostname);
    return (
      out.success === true &&
      out.action === TURNSTILE_ACTION &&
      typeof out.hostname === 'string' &&
      hosts.includes(out.hostname)
    );
  } catch {
    return false;
  }
}

export async function handleSignup(
  request: Request,
  env: SignupEnv,
  doFetch: Fetch = fetch,
  now: () => Date = () => new Date(),
): Promise<Response> {
  if (request.method !== 'POST') return fail(405, 'Método no permitido.');
  const missing = REQUIRED.find((k) => !env[k]);
  if (missing) {
    console.error(`registro: missing env ${missing}`);
    return fail(503, 'El registro no está disponible. Escríbenos por WhatsApp.');
  }
  const origins = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (!origins.includes(request.headers.get('Origin') ?? '')) {
    return fail(403, 'Origen no permitido.');
  }
  if (!(request.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) {
    return fail(415, 'Formato no admitido.');
  }
  const raw = await readBody(request);
  if (raw === null) return fail(413, 'Los datos enviados son demasiado grandes.');

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error();
    body = parsed as Record<string, unknown>;
  } catch {
    return fail(400, 'No pudimos leer los datos.');
  }

  const { website, turnstileToken, ...data } = body;
  // Honeypot: bots fill every field. Answer as if it worked, send nothing.
  if (typeof website === 'string' && website.trim() !== '') return reply(200, { ok: true });

  if (!(await turnstileOk(turnstileToken, env, request, origins, doFetch))) {
    return fail(400, 'No pudimos comprobar que eres una persona. Vuelve a intentarlo.');
  }

  const result = SignupInputSchema.safeParse(data);
  if (!result.success) {
    // Paths only: never echo the values back.
    const fields = [...new Set(result.error.issues.map((i) => i.path.join('.')))].slice(0, 30);
    return fail(400, 'Revisa los datos marcados.', { fields });
  }
  const signup = result.data;
  const outcome = await openTrial(env, signup, request.headers.get('CF-Connecting-IP'), doFetch);
  if (outcome.kind === 'taken') {
    return fail(400, 'Esa dirección web ya está en uso. Elige otra o deja el campo vacío.', {
      code: 'SUBDOMAIN_TAKEN',
      fields: ['access.preferredSubdomain'],
    });
  }
  if (outcome.kind === 'limited') {
    return fail(
      429,
      'Recibimos varios registros tuyos. Espera una hora o escríbenos por WhatsApp.',
    );
  }
  const trial = outcome.kind === 'opened' ? outcome.trial : null;
  const input: SignupInput = trial
    ? { ...signup, access: { ...signup.access, preferredSubdomain: trial.slug } }
    : signup;
  const at = now();
  const doc = buildSignupDocument(input, at);
  // One text for both channels: the panel reads the same JSON as the mail attachment.
  const docText = JSON.stringify(doc, null, 2);
  const inbox = await storeInInbox(env, input.submissionId, docText, at);
  const mode = trial
    ? 'prueba automática'
    : input.startMode === 'TRIAL'
      ? 'prueba gratis'
      : 'contratar';
  const subject = `Registro ${PRODUCT.name}: ${input.brand.academyName} (${mode})`;

  let status = 0;
  try {
    const res = await doFetch(RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `signup-${input.submissionId}`,
      },
      body: JSON.stringify({
        from: env.SIGNUP_MAIL_FROM,
        to: [env.SIGNUP_MAIL_TO],
        reply_to: input.profile.email,
        subject,
        text: trial ? `${TRIAL_NOTE}${trial.url}\n\n${signupSummary(input)}` : signupSummary(input),
        attachments: [
          {
            filename: signupFileName(input.brand.academyName),
            content: toBase64(docText),
          },
        ],
        tags: [{ name: 'source', value: 'signup' }],
      }),
    });
    status = res.status;
  } catch {
    status = 0;
  }
  console.log(
    `registro: ${input.submissionId} mail=${status} inbox=${inbox}${outcome.kind === 'off' ? '' : ` trial=${outcome.kind}`}`,
  );
  const mailed = status >= 200 && status < 300;
  if (!mailed && inbox !== 'ok' && !trial) {
    return fail(502, 'No pudimos enviar tus datos. Inténtalo de nuevo o escríbenos por WhatsApp.');
  }
  return reply(200, {
    ok: true,
    submissionId: input.submissionId,
    ...(trial ? { trial: { status: trial.status, url: trial.url } } : {}),
  });
}

/** Pages Functions entry point (`functions/api/registro.ts`); any method other than POST is 405. */
export const onRequest = ({ request, env }: { request: Request; env: SignupEnv }) =>
  handleSignup(request, env);
