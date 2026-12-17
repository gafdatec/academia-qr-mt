import { describe, expect, it, vi } from 'vitest';
import { handleSignup, type SignupEnv } from './registro';
import { handleConfirm } from './trial';

const POOL = {
  POOL_API_URL: 'https://app.acadexy.app',
  POOL_SIGNUP_TOKEN: 'secret-of-the-pool-0123456789abcdef',
};
const ENV: SignupEnv = {
  RESEND_API_KEY: 're_test_key',
  TURNSTILE_SECRET_KEY: 'ts_secret',
  ALLOWED_ORIGINS: 'https://acadexy.app, https://www.acadexy.app',
  SIGNUP_MAIL_FROM: 'Acadexy <registro@notificaciones.acadexy.app>',
  SIGNUP_MAIL_TO: 'gafdatec@gmail.com',
  ...POOL,
};
const ID = '0b5e9a3c-1c9e-4f8a-9d3e-6a7b8c9d0e1f';
const SIGNUP = {
  submissionId: ID,
  startMode: 'TRIAL',
  plan: 'BASIC',
  profile: {
    customerType: 'PERSON',
    legalName: 'Rosa Quispe Mamani',
    documentType: 'DNI',
    documentNumber: '12345678',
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
};

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(`https://acadexy.app${path}`, {
    method: 'POST',
    headers: {
      Origin: 'https://acadexy.app',
      'Content-Type': 'application/json',
      'CF-Connecting-IP': '203.0.113.9',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** Turnstile and Resend fine; the pool answers what each test says (`null` = unreachable). */
function net(pool: { status: number; body: unknown } | null, mail = 200) {
  return vi.fn(async (url: RequestInfo | URL, _init?: RequestInit) => {
    const at = String(url);
    if (at.includes('turnstile')) {
      return Response.json({ success: true, action: 'signup', hostname: 'acadexy.app' });
    }
    if (at.includes('resend')) return Response.json({ id: 'm' }, { status: mail });
    if (!pool) throw new Error('unreachable');
    return Response.json(pool.body, { status: pool.status });
  });
}
const to = (f: ReturnType<typeof net>, part: string) =>
  f.mock.calls.find(([url]) => String(url).includes(part))?.[1];

async function signup(
  f: ReturnType<typeof net>,
  over: Record<string, unknown> = {},
  env: SignupEnv = ENV,
) {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const request = post('/api/registro', { ...SIGNUP, turnstileToken: 'ok', website: '', ...over });
  const res = await handleSignup(request, env, f as unknown as typeof fetch);
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

const OPENED = {
  status: 200,
  body: { status: 'sent', slug: 'nandu-2', url: 'https://nandu-2.acadexy.app' },
};

describe('F41 · POST /api/registro opens the trial', () => {
  it('asks the pool with the secret and tells the visitor and Gafda', async () => {
    const f = net(OPENED);
    const { status, body } = await signup(f);
    expect(status).toBe(200);
    expect(body).toEqual({
      ok: true,
      submissionId: ID,
      trial: { status: 'sent', url: 'https://nandu-2.acadexy.app' },
    });
    const call = to(f, 'app.acadexy.app/api/v1/trial-signups');
    expect(new Headers(call?.headers).get('authorization')).toBe(
      `Bearer ${POOL.POOL_SIGNUP_TOKEN}`,
    );
    const sent = JSON.parse(String(call?.body));
    expect(sent.visitorIp).toBe('203.0.113.9');
    expect(sent.signup).toMatchObject({ submissionId: ID, startMode: 'TRIAL' });
    expect(JSON.stringify(sent)).not.toContain('turnstileToken');

    const mail = JSON.parse(String(to(f, 'resend')?.body));
    expect(mail.subject).toContain('prueba automática');
    expect(mail.text).toContain('https://nandu-2.acadexy.app');
    const bytes = Uint8Array.from(atob(mail.attachments[0].content), (c) => c.charCodeAt(0));
    const doc = JSON.parse(new TextDecoder().decode(bytes));
    expect(doc.schemaVersion).toBe('acadexy.signup/1');
    expect(doc.access.preferredSubdomain).toBe('nandu-2');
  });

  it('a subdomain in use is a field error and nothing is sent to Gafda', async () => {
    const f = net({ status: 409, body: { code: 'SUBDOMAIN_TAKEN' } });
    const { status, body } = await signup(f);
    expect([status, body.code, body.fields]).toEqual([
      400,
      'SUBDOMAIN_TAKEN',
      ['access.preferredSubdomain'],
    ]);
    expect(to(f, 'resend')).toBeUndefined();
    expect((await signup(net({ status: 429, body: { code: 'RATE_LIMITED' } }))).status).toBe(429);
  });

  it('if the pool does not open it, the signup goes by hand as always', async () => {
    for (const pool of [
      null,
      { status: 503, body: {} },
      { status: 401, body: { code: 'UNAUTHORIZED' } },
      { status: 409, body: { code: 'TRIAL_NOT_AVAILABLE' } },
      { status: 200, body: 'not what we expect' },
    ]) {
      const f = net(pool);
      expect((await signup(f)).body).toEqual({ ok: true, submissionId: ID });
      expect(JSON.parse(String(to(f, 'resend')?.body)).subject).toContain('prueba gratis');
    }
  });

  it('the trial is open even if the mail to Gafda fails', async () => {
    expect((await signup(net(OPENED, 500))).status).toBe(200);
  });

  it('never asks the pool: hiring, not configured, or an address without TLS', async () => {
    const cases: [Record<string, unknown>, SignupEnv][] = [
      [{ startMode: 'PAID', period: 'MONTHLY' }, ENV],
      [{}, { ...ENV, POOL_SIGNUP_TOKEN: '' }],
      [{}, { ...ENV, POOL_API_URL: undefined }],
      [{}, { ...ENV, POOL_API_URL: 'http://app.acadexy.app' }],
    ];
    for (const [over, env] of cases) {
      const f = net(OPENED);
      expect((await signup(f, over, env)).body.trial).toBeUndefined();
      expect(to(f, 'trial-signups')).toBeUndefined();
    }
  });
});

describe('F41 · POST /api/registro/confirmar', () => {
  const token = 'a'.repeat(43);
  const url = 'https://nandu.acadexy.app';
  const confirm = async (
    pool: { status: number; body: unknown } | null,
    body: unknown = { token },
    headers: Record<string, string> = {},
    env: Record<string, string | undefined> = { ...POOL, ALLOWED_ORIGINS: 'https://acadexy.app' },
  ) => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const f = net(pool);
    const res = await handleConfirm(
      post('/api/registro/confirmar', body, headers),
      env,
      f as unknown as typeof fetch,
    );
    return { status: res.status, res, f, body: (await res.json()) as Record<string, unknown> };
  };

  it('sends the browser to choose the password in its academy', async () => {
    const passwordUrl = `${url}/restablecer-contrasena?token=x`;
    const ok = await confirm({ status: 200, body: { slug: 'nandu', url, passwordUrl } });
    expect(ok.body).toEqual({ ok: true, url, passwordUrl });
    expect(ok.res.headers.get('cache-control')).toBe('no-store');
    expect(JSON.parse(String(to(ok.f, '/confirm')?.body))).toEqual({
      token,
      visitorIp: '203.0.113.9',
    });
    const before = await confirm({ status: 200, body: { slug: 'nandu', url, passwordUrl: null } });
    expect(before.body).toEqual({ ok: true, url, passwordUrl: null });
  });

  it('an address outside the academy is never given to the browser', async () => {
    const bad = { slug: 'nandu', url, passwordUrl: 'https://evil.example/?token=x' };
    expect((await confirm({ status: 200, body: bad })).status).toBe(502);
  });

  it('wrong token, expired link, limits and failures', async () => {
    for (const body of ['{', {}, { token: 'short' }, { token: `${token}x` }, 'x'.repeat(2000)]) {
      const r = await confirm(null, body);
      expect([r.status, r.body.code]).toEqual([400, 'INVALID']);
      expect(r.f).not.toHaveBeenCalled();
    }
    const expired = await confirm({ status: 400, body: { code: 'INVALID_SIGNUP_TOKEN' } });
    expect([expired.status, expired.body.code]).toEqual([400, 'INVALID']);
    expect((await confirm({ status: 429, body: {} })).status).toBe(429);
    expect((await confirm(null)).status).toBe(502);
  });

  it('only from the site, as JSON, and only when configured', async () => {
    const ok = { status: 200, body: { slug: 'n', url, passwordUrl: null } };
    expect((await confirm(ok, { token }, { Origin: 'https://evil.example' })).status).toBe(403);
    expect((await confirm(ok, { token }, { 'Content-Type': 'text/plain' })).status).toBe(415);
    expect((await confirm(ok, { token }, {}, {})).status).toBe(503);
  });
});
