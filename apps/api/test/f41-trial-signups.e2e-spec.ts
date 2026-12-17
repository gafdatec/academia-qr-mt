// F40 + F41 · brand of the academy of a subdomain, and trials opened from the sales site (pool).
import { randomBytes, randomUUID } from 'node:crypto';
import {
  ACADEMY_HEADER,
  type AcademyBrandDto,
  AcademyBrandSchema,
  academyOrigin,
  BRAND,
} from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, type MockInstance, vi } from 'vitest';
import { MAIL_PROVIDER, type MailProvider } from '../src/infra/mail/mail-provider.js';
import { TrialSignupsService } from '../src/modules/trial-signups/trial-signups.service.js';
import { createAcademy, dropAcademy } from './support/academies.js';
import { ownerDatabaseUrl } from './support/app-role.js';
import { createTestApp } from './support/create-test-app.js';
import { login, ORIGIN } from './support/fixtures.js';
import { Api } from './support/people.js';

const TOKEN = 'f41-trial-signup-token-0123456789abcdefghij';
const tag = randomBytes(3).toString('hex');
/** A valid DNI-shaped number of this run. */
const dni = () => String(10_000_000 + (randomBytes(4).readUInt32BE() % 80_000_000));

const signup = (o: { slug?: string; email?: string; dni?: string; shortName?: string } = {}) => ({
  submissionId: randomUUID(),
  startMode: 'TRIAL',
  plan: 'MULTISITE',
  profile: {
    customerType: 'PERSON',
    legalName: 'Ana María Ríos Paz',
    documentType: 'DNI',
    documentNumber: o.dni ?? dni(),
    address: 'Av. Los Andes 123, Huancayo, Junín',
    email: 'Ana@Example.com',
    phone: '999888777',
  },
  brand: {
    academyName: `Academia F41 ${tag}`,
    shortName: o.shortName ?? `F41 ${tag}`,
    initials: 'LA',
    primaryColor: '#C8102E',
    province: 'Huancayo',
    hasLogo: false,
  },
  access: {
    replyToEmail: 'hola@andes.example',
    adminName: 'Ana María Ríos Paz',
    adminEmail: o.email ?? `f41-${randomBytes(4).toString('hex')}@test.local`,
    ...(o.slug ? { preferredSubdomain: o.slug } : {}),
  },
  consents: {
    familiesInformed: true,
    under14Consent: true,
    willAcceptTerms: true,
    signupPrivacy: true,
  },
});

describe('F40 + F41 · brand and instant trial (pool, e2e)', () => {
  let app: NestExpressApplication;
  let owner: pg.Client;
  let api: Api;
  let send: MockInstance<MailProvider['send']>;

  const clean = async () => {
    const { rows } = await owner.query<{ id: string }>(
      `SELECT id FROM academies WHERE slug LIKE 'f41-%'`,
    );
    for (const row of rows) await dropAcademy(owner, row.id);
    await owner.query('DELETE FROM trial_signups');
  };

  beforeAll(async () => {
    app = await createTestApp(
      { TENANCY_MODE: 'pool', TRIAL_SIGNUP_TOKEN: TOKEN, SITE_URL: 'https://site.example' },
      [],
      { realSubscription: true },
    );
    api = new Api(app);
    owner = new pg.Client({ connectionString: ownerDatabaseUrl() });
    await owner.connect();
    await clean();
    send = vi.spyOn(app.get<MailProvider>(MAIL_PROVIDER), 'send');
  }, 60_000);

  afterAll(async () => {
    await clean();
    await owner?.end();
    await app?.close();
  });

  const post = (path: string, body: object, token: string | null = TOKEN) => {
    const req = request(app.getHttpServer()).post(`/api/v1/trial-signups${path}`);
    return (token ? req.set('Authorization', `Bearer ${token}`) : req).send(body);
  };
  const open = (s: object, visitorIp?: string) =>
    post('', { signup: s, ...(visitorIp ? { visitorIp } : {}) });
  const linkToken = () => {
    const text = send.mock.calls.at(-1)?.[0].text ?? '';
    return /https:\/\/site\.example\/registro\/confirmar#([A-Za-z0-9_-]{43})/.exec(text)?.[1] ?? '';
  };

  it('both routes need the secret of the site; a browser of another origin is refused', async () => {
    for (const path of ['', '/confirm']) {
      const body = path ? { token: 'x'.repeat(43) } : { signup: signup() };
      for (const token of [null, 'nope']) {
        const res = await post(path, body, token);
        expect([path, res.status, res.body.code]).toEqual([path, 401, 'UNAUTHORIZED']);
      }
    }
    const paid = { ...signup(), startMode: 'PAID', period: 'MONTHLY' };
    expect((await open(paid)).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });

  it('signup → email → link → academy with its brand → password → first session', async () => {
    const s = signup({ slug: `f41-a-${tag}` });
    const opened = await open(s);
    const url = academyOrigin(ORIGIN, `f41-a-${tag}`);
    expect([opened.status, opened.body]).toEqual([
      200,
      { status: 'sent', slug: `f41-a-${tag}`, url },
    ]);
    expect(send.mock.calls.at(-1)?.[0]).toMatchObject({
      template: 'TRIAL_CONFIRM',
      to: { email: s.access.adminEmail },
    });
    // nothing exists until the email is confirmed
    const brandOf = (slug: string) =>
      request(app.getHttpServer()).get('/api/v1/academy/brand').set(ACADEMY_HEADER, slug);
    expect((await brandOf(`f41-a-${tag}`)).status).toBe(404);

    const token = linkToken();
    const confirmed = await post('/confirm', { token, visitorIp: '203.0.113.9' });
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    expect(confirmed.body).toMatchObject({ slug: `f41-a-${tag}`, url });

    // the 404 of a moment ago is not cached
    const brand = await brandOf(`f41-a-${tag}`);
    expect(brand.status).toBe(200);
    expect(AcademyBrandSchema.parse(brand.body)).toEqual({
      slug: `f41-a-${tag}`,
      name: `Academia F41 ${tag}`,
      shortName: `F41 ${tag}`,
      subtitle: '',
      initials: 'LA',
      primaryColor: '#c8102e',
      logo: null,
      defaultProvince: 'Huancayo',
      sport: 'football',
    });

    const reset = new URL(confirmed.body.passwordUrl);
    expect(reset.origin + reset.pathname).toBe(`${url}/restablecer-contrasena`);
    api.academies.admin = `f41-a-${tag}`;
    const password = 'Clave-Nueva-2026!';
    const changed = await api
      .call('admin', 'post', '/auth/password/reset')
      .send({ token: reset.searchParams.get('token'), newPassword: password });
    expect(changed.status).toBe(204);
    api.sessions.admin = await login(app, s.access.adminEmail, password, `f41-a-${tag}`);
    expect((await api.call('admin', 'get', '/me')).body).toMatchObject({
      firstName: 'Ana María',
      lastName: 'Ríos Paz',
      role: 'SYSTEM_ADMIN',
    });
    expect((await api.call('admin', 'get', '/subscription/status')).body).toMatchObject({
      state: 'TRIAL',
      plan: null,
      daysLeft: 7,
    });
    expect((await api.call('admin', 'get', '/academy-profile')).body.profile).toMatchObject({
      legalName: 'Ana María Ríos Paz',
      documentNumber: s.profile.documentNumber,
      email: 'ana@example.com',
    });

    // the link again, and the same signup again: the academy, never a second one nor a password
    expect((await post('/confirm', { token })).body).toEqual({
      slug: `f41-a-${tag}`,
      url,
      passwordUrl: null,
    });
    expect((await open(s)).body.status).toBe('created');
    const { rows } = await owner.query(
      `SELECT (SELECT count(*)::int FROM academies WHERE slug LIKE $1) AS academies,
              (SELECT count(*)::int FROM trial_signups WHERE data IS NOT NULL AND id = $2) AS kept,
              (SELECT count(*)::int FROM audit_logs l JOIN academies a ON a.id = l.academy_id
                WHERE a.slug LIKE $1 AND l.entity = 'academy' AND l.action = 'CREATE') AS audited`,
      [`f41-a-${tag}%`, s.submissionId],
    );
    expect(rows).toEqual([{ academies: 1, kept: 0, audited: 1 }]);

    // one trial per document: the answer does not say why
    const again = await open(signup({ dni: s.profile.documentNumber }));
    expect([again.status, again.body.code]).toEqual([409, 'TRIAL_NOT_AVAILABLE']);
    expect(JSON.stringify(again.body)).not.toContain('TRIAL_USED');
  });

  it('a chosen subdomain that is taken is refused; a proposed one gets a number', async () => {
    const slug = `f41-b-${tag}`;
    expect((await open(signup({ slug }))).status).toBe(200);
    const taken = await open(signup({ slug }));
    expect([taken.status, taken.body.code]).toEqual([409, 'SUBDOMAIN_TAKEN']);
    const proposed = await open(signup({ shortName: `F41 b ${tag}` }));
    expect(proposed.body.slug).toBe(`${slug}-2`);
    // the Panel reads it back as `preferredSubdomain` (30 at most)
    const long = await open(signup({ shortName: `F41 ${'x'.repeat(20)}` }));
    const again = await open(signup({ shortName: `F41 ${'x'.repeat(20)}` }));
    expect([long.body.slug.length <= 30, again.body.slug]).toEqual([true, `${long.body.slug}-2`]);
  });

  it('wrong, expired and concurrent links', async () => {
    const bad = await post('/confirm', { token: 'x'.repeat(43) });
    expect([bad.status, bad.body.code]).toEqual([400, 'INVALID_SIGNUP_TOKEN']);
    await open(signup({ slug: `f41-c-${tag}` }));
    const token = linkToken();
    await owner.query(
      `UPDATE trial_signups SET expires_at = now() - interval '1 minute' WHERE slug = $1`,
      [`f41-c-${tag}`],
    );
    expect((await post('/confirm', { token })).body.code).toBe('INVALID_SIGNUP_TOKEN');
    expect(await app.get(TrialSignupsService).purgeExpired()).toBeGreaterThanOrEqual(1);

    await open(signup({ slug: `f41-d-${tag}` }));
    const twice = linkToken();
    const both = await Promise.all([0, 1, 2].map(() => post('/confirm', { token: twice })));
    expect(both.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(both.filter((r) => r.body.passwordUrl !== null)).toHaveLength(1);
  });

  it('if the email cannot be sent the site is told (and treats it by hand)', async () => {
    send.mockRejectedValueOnce(new Error('resend down'));
    const res = await open(signup({ slug: `f41-e-${tag}` }));
    expect([res.status, res.body.code]).toEqual([503, 'SERVICE_UNAVAILABLE']);
  });

  it('limits per visitor and per email', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await open(signup(), '198.51.100.7')).status);
    expect(codes).toEqual([200, 200, 200, 200, 200, 429]);
    const email = `f41-same-${tag}@test.local`;
    const mails: number[] = [];
    for (let i = 0; i < 4; i++) mails.push((await open(signup({ email }))).status);
    expect(mails).toEqual([200, 200, 200, 429]);
  });

  it('logo: only of the academy, through a signed address', async () => {
    const id = await createAcademy(owner, `f41-logo-${tag}`);
    const get = (path: string) =>
      request(app.getHttpServer())
        .get(`/api/v1/academy/${path}`)
        .set(ACADEMY_HEADER, `f41-logo-${tag}`);
    expect((await get('logo')).status).toBe(404);
    await owner.query('UPDATE academies SET logo_path = $2 WHERE id = $1', [
      id,
      `academies/${id}/brand/logo-1.png`,
    ]);
    const brand = (await get('brand')).body as AcademyBrandDto;
    expect(brand.logo?.src).toMatch(/^\/api\/v1\/academy\/logo\?v=[0-9a-f]{8}$/);
    const logo = await get('logo?v=1');
    expect(logo.status).toBe(302);
    expect(logo.headers.location).toContain('/api/v1/storage/local/');
    expect(logo.headers['cache-control']).toContain('private');
  });

  it('a dedicated installation: its own brand, and no trials', async () => {
    const dedicated = await createTestApp();
    try {
      const http = request(dedicated.getHttpServer());
      expect((await http.get('/api/v1/academy/brand')).body).toMatchObject({ name: BRAND.name });
      const res = await http.post('/api/v1/trial-signups').send({ signup: signup() });
      expect(res.status).toBe(503);
    } finally {
      await dedicated.close();
    }
    await expect(createTestApp({ TRIAL_SIGNUP_TOKEN: TOKEN })).rejects.toThrow(/pool/);
  });
});
