import {
  bytesToBase64Url,
  dniCheckCharacters,
  INBOX_TTL_SECONDS,
  openInbox,
  parseInboxEnvelope,
  SIGNUP_SCHEMA_VERSION,
} from '@alq/shared';
import { describe, expect, it, vi } from 'vitest';
import { handleSignup, type SignupEnv } from './registro';

const ENV: SignupEnv = {
  RESEND_API_KEY: 're_test_key',
  TURNSTILE_SECRET_KEY: 'ts_secret',
  ALLOWED_ORIGINS: 'https://acadexy.app, https://www.acadexy.app',
  SIGNUP_MAIL_FROM: 'Acadexy <registro@notificaciones.acadexy.app>',
  SIGNUP_MAIL_TO: 'gafdatec@gmail.com',
};

const DNI = '12345678';

function signup(over: Record<string, unknown> = {}) {
  return {
    submissionId: '0b5e9a3c-1c9e-4f8a-9d3e-6a7b8c9d0e1f',
    startMode: 'TRIAL',
    plan: 'BASIC',
    profile: {
      customerType: 'PERSON',
      legalName: 'Rosa Quispe Mamani',
      documentType: 'DNI',
      documentNumber: DNI,
      documentCheck: dniCheckCharacters(DNI)?.digit,
      address: 'Av. Huancavelica 123, El Tambo, Huancayo, Junín',
      email: 'rosa@example.com',
      phone: '916 501 927',
    },
    brand: {
      academyName: 'Academia Ñandú F.C.',
      shortName: 'Ñandú',
      initials: 'AN',
      primaryColor: '#0066FD',
      province: 'Junín',
      hasLogo: false,
    },
    access: {
      replyToEmail: 'academia@gmail.com',
      adminName: 'Rosa Quispe',
      adminEmail: 'rosa@example.com',
    },
    consents: {
      familiesInformed: true,
      under14Consent: true,
      willAcceptTerms: true,
      signupPrivacy: true,
    },
    turnstileToken: 'token-ok',
    website: '',
    ...over,
  };
}

function post(body: unknown, headers: Record<string, string> = {}, method = 'POST') {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return new Request('https://acadexy.app/api/registro', {
    method,
    headers: {
      Origin: 'https://acadexy.app',
      'Content-Type': 'application/json',
      'CF-Connecting-IP': '203.0.113.9',
      ...headers,
    },
    body: method === 'POST' ? text : undefined,
  });
}

function fakeFetch(
  turnstile: Record<string, unknown> = {
    success: true,
    action: 'signup',
    hostname: 'acadexy.app',
  },
  resendStatus = 200,
) {
  return vi.fn(async (url: RequestInfo | URL, _init?: RequestInit) => {
    if (String(url).includes('turnstile')) return Response.json(turnstile);
    return new Response(JSON.stringify({ id: 'email_1' }), { status: resendStatus });
  });
}

const NOW = () => new Date('2026-11-27T15:00:00Z');

async function run(req: Request, f = fakeFetch(), env = ENV) {
  const res = await handleSignup(req, env, f as unknown as typeof fetch, NOW);
  return { res, json: (await res.json()) as Record<string, unknown>, f };
}

const resendCall = (f: ReturnType<typeof fakeFetch>) =>
  f.mock.calls.find(([u]) => String(u).includes('resend'));

describe('POST /api/registro (B28)', () => {
  it('mails the signup to Gafda with the <slug>.json attachment', async () => {
    const { res, json, f } = await run(post(signup()));
    expect(res.status).toBe(200);
    expect(json).toEqual({ ok: true, submissionId: '0b5e9a3c-1c9e-4f8a-9d3e-6a7b8c9d0e1f' });
    expect(res.headers.get('Cache-Control')).toBe('no-store');

    const [, init] = resendCall(f) ?? [];
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer re_test_key');
    expect(headers['Idempotency-Key']).toBe('signup-0b5e9a3c-1c9e-4f8a-9d3e-6a7b8c9d0e1f');
    const mail = JSON.parse(String(init?.body));
    expect(mail.to).toEqual(['gafdatec@gmail.com']);
    expect(mail.from).toBe(ENV.SIGNUP_MAIL_FROM);
    expect(mail.reply_to).toBe('rosa@example.com');
    expect(mail.subject).toBe('Registro Acadexy: Academia Ñandú F.C. (prueba gratis)');
    expect(mail.text).toContain('Academia: Academia Ñandú F.C.');
    expect(mail.attachments).toHaveLength(1);
    expect(mail.attachments[0].filename).toBe('academia-nandu-f-c.json');
    const bytes = Uint8Array.from(atob(mail.attachments[0].content), (c) => c.charCodeAt(0));
    const doc = JSON.parse(new TextDecoder().decode(bytes));
    expect(doc.schemaVersion).toBe(SIGNUP_SCHEMA_VERSION);
    expect(doc.submittedAt).toBe('2026-11-27T15:00:00.000Z');
    expect(doc.brand.academyName).toBe('Academia Ñandú F.C.');
    expect(doc).not.toHaveProperty('turnstileToken');
    expect(doc).not.toHaveProperty('website');
  });

  it('checks Turnstile with the secret, the token and the visitor IP', async () => {
    const { f } = await run(post(signup()));
    const [url, init] = f.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    const form = init?.body as FormData;
    expect(form.get('secret')).toBe('ts_secret');
    expect(form.get('response')).toBe('token-ok');
    expect(form.get('remoteip')).toBe('203.0.113.9');
  });

  it.each([
    ['failed challenge', { success: false, action: 'signup', hostname: 'acadexy.app' }],
    ['other action', { success: true, action: 'login', hostname: 'acadexy.app' }],
    ['other hostname', { success: true, action: 'signup', hostname: 'evil.example' }],
  ])('Turnstile %s → 400 and no mail', async (_, out) => {
    const { res, f } = await run(post(signup()), fakeFetch(out));
    expect(res.status).toBe(400);
    expect(resendCall(f)).toBeUndefined();
  });

  it('rejects a missing token without calling Turnstile', async () => {
    const { res, f } = await run(post(signup({ turnstileToken: undefined })));
    expect(res.status).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });

  it('honeypot filled → 200 but nothing is checked or sent', async () => {
    const { res, f } = await run(post(signup({ website: 'http://spam.example' })));
    expect(res.status).toBe(200);
    expect(f).not.toHaveBeenCalled();
  });

  it('only POST, from the allowed origins, as JSON, under the size cap', async () => {
    expect((await run(post('', {}, 'GET'))).res.status).toBe(405);
    expect((await run(post(signup(), { Origin: 'https://evil.example' }))).res.status).toBe(403);
    expect((await run(post(signup(), { Origin: '' }))).res.status).toBe(403);
    expect((await run(post(signup(), { 'Content-Type': 'text/plain' }))).res.status).toBe(415);
    const big = JSON.stringify(signup({ filler: 'x'.repeat(20_000) }));
    expect((await run(post(big))).res.status).toBe(413);
    expect((await run(post('{nope'))).res.status).toBe(400);
    expect((await run(post('[1,2]'))).res.status).toBe(400);
    expect((await run(post(signup(), { Origin: 'https://www.acadexy.app' }))).res.status).toBe(200);
  });

  it('invalid data → 400 with the field paths only, never the values', async () => {
    const bad = signup();
    (bad.brand as Record<string, unknown>).academyName = 'Los Andes\r\nBcc: x@evil.example';
    (bad.profile as Record<string, unknown>).email = 'no-es-correo';
    const { res, json, f } = await run(post(bad));
    expect(res.status).toBe(400);
    expect(json.fields).toEqual(expect.arrayContaining(['brand.academyName', 'profile.email']));
    expect(JSON.stringify(json)).not.toContain('evil.example');
    expect(JSON.stringify(json)).not.toContain('no-es-correo');
    expect(resendCall(f)).toBeUndefined();
  });

  it.each([[422], [500]])('Resend %s → 502 without provider details', async (status) => {
    const { res, json } = await run(post(signup()), fakeFetch(undefined, status));
    expect(res.status).toBe(502);
    expect(JSON.stringify(json)).not.toMatch(/resend|email_1/i);
  });

  it('a network error of Resend → 502', async () => {
    const f = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).includes('turnstile'))
        return Response.json({ success: true, action: 'signup', hostname: 'acadexy.app' });
      throw new Error('boom');
    });
    expect((await run(post(signup()), f as never)).res.status).toBe(502);
  });

  it('missing configuration → 503 naming only the variable in the log', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { res, f } = await run(post(signup()), fakeFetch(), { ...ENV, RESEND_API_KEY: '' });
    expect(res.status).toBe(503);
    expect(f).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith('registro: missing env RESEND_API_KEY');
  });

  it('logs only the submission id and the mail status (no personal data)', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await run(post(signup()));
    const lines = log.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(lines).toBe('registro: 0b5e9a3c-1c9e-4f8a-9d3e-6a7b8c9d0e1f mail=200 inbox=off');
  });

  it('hiring now needs the billing period', async () => {
    const { res, json } = await run(post(signup({ startMode: 'PAID' })));
    expect(res.status).toBe(400);
    expect(json.fields).toEqual(['period']);
  });
});

describe('POST /api/registro → panel inbox (B31)', () => {
  async function inboxEnv(put = vi.fn(async () => undefined)) {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
      'deriveBits',
    ]);
    const publicKey = bytesToBase64Url(
      new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)),
    );
    const env: SignupEnv = { ...ENV, SIGNUP_INBOX_KV: { put }, INBOX_PUBLIC_KEY: publicKey };
    return { env, put, privateKey: pair.privateKey, publicKey };
  }

  it('stores the SAME document text as the attachment, sealed, for 7 days', async () => {
    const k = await inboxEnv();
    const { res, f } = await run(post(signup()), fakeFetch(), k.env);
    expect(res.status).toBe(200);
    expect(k.put).toHaveBeenCalledTimes(1);
    const [key, value, options] = k.put.mock.calls[0] as unknown as [string, string, object];
    expect(key).toBe('signup:0b5e9a3c-1c9e-4f8a-9d3e-6a7b8c9d0e1f');
    expect(options).toEqual({ expirationTtl: INBOX_TTL_SECONDS });
    expect(value).not.toContain('Rosa');
    expect(value).not.toContain('12345678');
    const envelope = parseInboxEnvelope(value);
    if (!envelope) throw new Error('must be an envelope');
    const text = await openInbox(envelope, k.privateKey, k.publicKey);
    const mail = JSON.parse(String(resendCall(f)?.[1]?.body));
    const bytes = Uint8Array.from(atob(mail.attachments[0].content), (c) => c.charCodeAt(0));
    expect(text).toBe(new TextDecoder().decode(bytes));
    expect(envelope.createdAt).toBe('2026-11-27T15:00:00.000Z');
  });

  it('mail down but inbox stored → 200 (the panel has it); both down → 502', async () => {
    const k = await inboxEnv();
    expect((await run(post(signup()), fakeFetch(undefined, 500), k.env)).res.status).toBe(200);
    const broken = await inboxEnv(
      vi.fn(async () => {
        throw new Error('kv down');
      }),
    );
    expect((await run(post(signup()), fakeFetch(undefined, 500), broken.env)).res.status).toBe(502);
  });

  it('a KV failure never blocks the mail and logs only the outcome', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const broken = await inboxEnv(
      vi.fn(async () => {
        throw new Error('kv down: Rosa 12345678');
      }),
    );
    const { res, f } = await run(post(signup()), fakeFetch(), broken.env);
    expect(res.status).toBe(200);
    expect(resendCall(f)).toBeDefined();
    const lines = log.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(lines).toBe('registro: 0b5e9a3c-1c9e-4f8a-9d3e-6a7b8c9d0e1f mail=200 inbox=fail');
  });

  it('half configured or a bad key → mail only, nothing stored', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const k = await inboxEnv();
    await run(post(signup()), fakeFetch(), { ...k.env, INBOX_PUBLIC_KEY: '' });
    await run(post(signup()), fakeFetch(), { ...k.env, INBOX_PUBLIC_KEY: 'not-a-key' });
    expect(k.put).not.toHaveBeenCalled();
    const lines = log.mock.calls.map((c) => String(c[0]).split(' ').pop());
    expect(lines).toEqual(['inbox=misconfigured', 'inbox=fail']);
  });

  it('honeypot and invalid data never reach the inbox', async () => {
    const k = await inboxEnv();
    await run(post(signup({ website: 'http://spam.example' })), fakeFetch(), k.env);
    await run(post(signup({ startMode: 'PAID' })), fakeFetch(), k.env);
    expect(k.put).not.toHaveBeenCalled();
  });
});
