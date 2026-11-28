import { randomUUID } from 'node:crypto';
import { addDaysIso, limaToday, PLAN_CATALOG, parseLicense } from '@alq/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type B13Context, b13Setup, b13Teardown } from './support/b13.js';
import { createTestApp } from './support/create-test-app.js';
import { login } from './support/fixtures.js';
import { Api } from './support/people.js';
import { issueLicense } from './support/subscription.js';

/** The legal profile the whole file uses (decision 38: company with RUC 20 + representative). */
const PROFILE = {
  customerType: 'COMPANY',
  legalName: 'Academia E2E S.A.C.',
  documentType: 'RUC',
  documentNumber: '20612538086',
  address: 'Av. Prueba 123, San Borja, Lima',
  representativeName: 'Ana Pérez Soto',
  representativeDocumentType: 'DNI',
  representativeDocumentNumber: '12345678',
  representativeDocumentCheck: '1',
  email: 'contacto@academia-e2e.pe',
  phone: '+51 999 888 777',
};
const CUSTOMER = 'RUC:20612538086';
/** Far in the future and without limit: other e2e files share this database. */
const far = () => addDaysIso(limaToday(), 800);

/**
 * B17 · academy legal profile, legal documents and license activation (decisions 36–38).
 * Licenses are issued by the real scripts/license/issue-license.mjs with the test key.
 */
describe('B17 · license activation and legal acceptance (e2e)', () => {
  let c: B13Context;
  beforeAll(async () => {
    c = await b13Setup({ realSubscription: true });
    const res = await c.api.call('system', 'put', '/academy-profile').send(PROFILE);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });
  afterAll(() => b13Teardown(c));

  const preview = async () => {
    const res = await c.api.call('system', 'get', '/legal/preview');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as {
      documentId: string;
      version: string;
      contentHash: string;
      content: string;
    }[];
  };
  const accept = async (ids = ['terms', 'dpa', 'privacy']) =>
    (await preview())
      .filter((d) => ids.includes(d.documentId))
      .map((d) => ({ documentId: d.documentId, version: d.version, contentHash: d.contentHash }));
  const activate = (token: string, acceptances: unknown[]) =>
    c.api.call('system', 'post', '/subscription/license').send({ token, acceptances });

  it('profile: SYSTEM_ADMIN edits (validated, audited masked); GENERAL_ADMIN reads; others 403', async () => {
    const bad = await c.api
      .call('system', 'put', '/academy-profile')
      .send({ ...PROFILE, documentNumber: '20612538087', representativeDocumentCheck: '9' });
    expect([bad.status, bad.body.code]).toEqual([400, 'VALIDATION_FAILED']);
    const paths = bad.body.errors.map((e: { path: string }) => e.path).sort();
    expect(paths).toEqual(['documentNumber', 'representativeDocumentCheck']);
    const got = await c.api.call('general', 'get', '/academy-profile');
    expect(got.status).toBe(200);
    expect(got.body.profile).toMatchObject({ legalName: PROFILE.legalName, receipt: 'factura' });
    expect(got.body.profile).not.toHaveProperty('representativeDocumentCheck');
    // audit F22-A (A1): the read-only role gets the document numbers masked; the owner does not
    expect(got.body.profile).toMatchObject({
      documentNumber: '********086',
      representativeDocumentNumber: `*****${PROFILE.representativeDocumentNumber.slice(-3)}`,
    });
    const own = await c.api.call('system', 'get', '/academy-profile');
    expect(own.body.profile).toMatchObject({
      documentNumber: PROFILE.documentNumber,
      representativeDocumentNumber: PROFILE.representativeDocumentNumber,
    });
    expect((await c.api.call('general', 'put', '/academy-profile').send(PROFILE)).status).toBe(403);
    expect((await c.api.call('site', 'get', '/academy-profile')).status).toBe(403);
    // Files run in parallel on one database and the profile is a singleton: if another file
    // already saved the same PROFILE, this file's PUT changes nothing and writes no audit. So check
    // every academy_profile audit (there is always at least the CREATE).
    const audits = await c.fx.db.auditLog.findMany({
      where: { entity: 'academy_profile' },
      select: { before: true, after: true },
    });
    expect(audits.length).toBeGreaterThan(0);
    expect(JSON.stringify(audits)).not.toContain('12345678');
  });

  it('legal documents: filled preview with SHA-256; terms and privacy public; DPA never public', async () => {
    const docs = await preview();
    expect(docs.map((d) => d.documentId)).toEqual(['terms', 'dpa', 'privacy']);
    const dpa = docs.find((d) => d.documentId === 'dpa');
    expect(dpa?.content).toContain(
      '**Academia E2E S.A.C.**, con RUC N.º 20612538086, representada por Ana Pérez Soto',
    );
    for (const d of docs) {
      expect(d.contentHash).toMatch(/^[0-9a-f]{64}$/);
      expect(d.content).not.toMatch(/\{\{|\[/);
    }
    const terms = await c.api.call('none', 'get', '/legal/terms');
    expect([terms.status, terms.body.contentHash]).toEqual([200, docs[0]?.contentHash]);
    expect((await c.api.call('none', 'get', '/legal/privacy')).body.content).toContain(
      'contacto@academia-e2e.pe',
    );
    expect((await c.api.call('none', 'get', '/legal/dpa')).status).toBe(404);
    expect((await c.api.call('none', 'get', '/legal/cookies')).status).toBe(404);
    for (const who of ['general', 'site']) {
      // audit F22-A: the DPA in the preview carries the owner's full document
      expect((await c.api.call(who, 'get', '/legal/preview')).status).toBe(403);
    }
  });

  it('activation is refused: bad token, other instance, other customer, documents missing or stale', async () => {
    const acc = await accept();
    const bad = await activate('ALQL1.abc.def', acc);
    expect([bad.status, bad.body.code]).toEqual([400, 'LICENSE_INVALID']);
    const valid = issueLicense({ paidUntil: far(), customer: CUSTOMER });
    // one character of R changed (the last characters can decode to the same bytes)
    const i = valid.lastIndexOf('.') + 10;
    const tampered = await activate(
      `${valid.slice(0, i)}${valid[i] === 'A' ? 'B' : 'A'}${valid.slice(i + 1)}`,
      acc,
    );
    expect(tampered.body.code).toBe('LICENSE_INVALID');
    const other = await activate(
      issueLicense({ paidUntil: far(), customer: CUSTOMER, instance: 'otra-academia' }),
      acc,
    );
    expect([other.status, other.body.code]).toEqual([409, 'LICENSE_INSTANCE_MISMATCH']);
    const payer = await activate(issueLicense({ paidUntil: far(), customer: 'DNI:12345678' }), acc);
    expect(payer.body.code).toBe('LICENSE_CUSTOMER_MISMATCH');
    const fresh = await c.fx.db.legalAcceptance.count();
    if (fresh === 0) {
      const missing = await activate(
        valid,
        acc.filter((a) => a.documentId === 'terms'),
      );
      expect([missing.status, missing.body.code]).toEqual([409, 'LEGAL_ACCEPTANCE_REQUIRED']);
    }
    const stale = acc.map((a) =>
      a.documentId === 'dpa' ? { ...a, contentHash: 'f'.repeat(64) } : a,
    );
    expect((await activate(valid, stale)).body.code).toBe('LEGAL_DOCUMENT_CHANGED');
    expect(
      (
        await c.api
          .call('site', 'post', '/subscription/license')
          .send({ token: valid, acceptances: acc })
      ).status,
    ).toBe(403);
    const none = await c.fx.db.subscriptionLicense.count({ where: { token: valid } });
    expect(none).toBe(0);
  });

  it('activation: license + exact copies + proof emails + audit (no token); idempotent; anti-rollback', async () => {
    const issuedAt = new Date().toISOString();
    const token = issueLicense({ paidUntil: far(), customer: CUSTOMER, issuedAt });
    const ok = await activate(token, await accept());
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.activated).toBe(true);
    expect(ok.body.status).toMatchObject({
      state: 'ACTIVE',
      plan: 'MULTISITE',
      studentLimit: null,
      legalPending: false,
    });
    expect(ok.body.acceptanceIds).toHaveLength(3);
    const rows = await c.fx.db.legalAcceptance.findMany({
      where: { id: { in: ok.body.acceptanceIds } },
    });
    expect(rows.every((r) => r.userId === c.userIds.system && r.content.length > 500)).toBe(true);
    expect(rows.every((r) => r.ipSha256?.length === 64 && r.licenseId)).toBe(true);
    const mails = await c.fx.db.emailOutbox.findMany({
      where: { relatedId: ok.body.acceptanceIds[0] },
    });
    expect(mails.map((m) => m.toEmail).sort()).toEqual([
      'contacto@academia-e2e.pe',
      'contacto@acadexy.app',
    ]);
    expect(mails.every((m) => m.template === 'LEGAL_ACCEPTANCE')).toBe(true);
    const audit = await c.fx.db.auditLog.findFirst({
      where: { entity: 'subscription_license', action: 'CREATE', actorId: c.userIds.system },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit?.after).toMatchObject({ plan: 'MULTISITE', studentLimit: null });
    expect(JSON.stringify(audit)).not.toContain(token.slice(6, 40));
    const again = await activate(token, []);
    expect([again.status, again.body.activated]).toEqual([200, false]);
    const older = issueLicense({
      paidUntil: far(),
      customer: CUSTOMER,
      issuedAt: new Date(Date.parse(issuedAt) - 60_000).toISOString(),
    });
    expect((await activate(older, [])).body.code).toBe('LICENSE_OUTDATED');
  });

  it('accepted copies: list and printable HTML for SYSTEM_ADMIN only', async () => {
    const list = await c.api.call('system', 'get', '/legal/acceptances');
    expect(list.status).toBe(200);
    const first = list.body[0];
    expect(first.customerDocument).toBe('RUC ********086');
    const html = await c.api.call('system', 'get', `/legal/acceptances/${first.id}/document`);
    expect(html.status).toBe(200);
    expect(html.headers['content-type']).toContain('text/html');
    expect(html.text).toContain(first.contentHash);
    expect(html.text).toContain('<h1>');
    for (const who of ['general', 'site']) {
      expect((await c.api.call(who, 'get', '/legal/acceptances')).status).toBe(403);
    }
  });

  it('new profile data → documents pending (14 days) → accepted again without a new license', async () => {
    // B20: an address never used before. A fixed one was already accepted by an earlier run on
    // the same database, so its documents were not pending any more (acceptances are kept).
    const changed = await c.api
      .call('system', 'put', '/academy-profile')
      .send({ ...PROFILE, address: `Av. Nueva ${Date.now()}, Surco, Lima` });
    expect(changed.status).toBe(200);
    const st = await c.api.call('site', 'get', '/subscription/status');
    expect(st.body).toMatchObject({
      legalPending: true,
      legalDeadline: addDaysIso(limaToday(), 14),
    });
    const acceptances = await accept(['terms', 'dpa']);
    const res = await c.api.call('system', 'post', '/legal/acceptances').send({ acceptances });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.status.legalPending).toBe(false);
  });

  it('LICENSE_TOKEN at boot: activated when newer, audited as system; the script applies plan defaults', async () => {
    const token = issueLicense({ paidUntil: far(), customer: CUSTOMER, licenseId: randomUUID() });
    const boot = await createTestApp({ LICENSE_TOKEN: token }, [], { realSubscription: true });
    try {
      const row = await c.fx.db.subscriptionLicense.findFirst({ where: { token } });
      expect(row?.activatedById).toBeNull();
      const audit = await c.fx.db.auditLog.findFirst({
        where: { entity: 'subscription_license', entityId: row?.id },
      });
      expect([audit?.actorId, (audit?.after as { source?: string })?.source]).toEqual([
        null,
        'LICENSE_TOKEN',
      ]);
    } finally {
      await boot.close();
    }
    const basic = parseLicense(
      issueLicense({ plan: 'BASIC', paidUntil: far(), customer: CUSTOMER }),
    );
    expect(basic?.payload.studentLimit).toBe(PLAN_CATALOG[0]?.studentLimit);
    expect(basic?.payload.graceDays).toBe(7);
  });

  it('without LICENSE_PUBLIC_KEY the activation answers 503 LICENSE_NOT_CONFIGURED', async () => {
    const app = await createTestApp({ LICENSE_PUBLIC_KEY: '' }, [], { realSubscription: true });
    try {
      const api = new Api(app);
      api.sessions.system = await login(app, (await c.fx.user('sys2', 'SYSTEM_ADMIN')).username);
      const res = await api
        .call('system', 'post', '/subscription/license')
        .send({ token: 'ALQL1.not-a-real-license', acceptances: [] });
      expect([res.status, res.body.code]).toEqual([503, 'LICENSE_NOT_CONFIGURED']);
    } finally {
      await app.close();
    }
  });
});
