import { randomInt } from 'node:crypto';
import {
  addDaysIso,
  LEGAL_VERSIONS,
  type LegalCatalog,
  type LegalTemplate,
  limaToday,
} from '@alq/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type B13Context, b13Setup, b13Teardown } from './support/b13.js';
import { createTestApp } from './support/create-test-app.js';
import { issueLicense } from './support/subscription.js';

const SECRET = 'cron-secret-b18-e2e-0123456789abcdefghijkl';
const today = limaToday();
/** Versions unique to this run: the e2e database is shared and keeps its rows. */
const M = randomInt(100, 1000);
const CURRENT = `${M}.0`;
const NEXT = `${M}.1`;

const version = (base: LegalTemplate, v: string, effectiveFrom: string): LegalTemplate => ({
  ...base,
  version: v,
  effectiveFrom,
  changes: [`Cambio de prueba ${v}.`],
  body: base.body.replace('\n\n', `\n\nTexto de prueba de la versión ${v}.\n\n`),
});

const terms = LEGAL_VERSIONS.terms[0] as LegalTemplate;
const dpa = LEGAL_VERSIONS.dpa[0] as LegalTemplate;
const privacy = LEGAL_VERSIONS.privacy[0] as LegalTemplate;
/**
 * Terms: CURRENT dated 30 days ago (deployed today) and NEXT published 10 days ahead. Privacy:
 * a new version in force today. The DPA stays at 1.0.
 */
const CATALOG: LegalCatalog = {
  terms: [
    terms,
    version(terms, CURRENT, addDaysIso(today, -30)),
    version(terms, NEXT, addDaysIso(today, 10)),
  ],
  dpa: [dpa],
  privacy: [privacy, version(privacy, CURRENT, today)],
};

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

interface PreviewDoc {
  documentId: string;
  version: string;
  contentHash: string;
  required: boolean;
  accepted: boolean;
  changes: string[];
  lastAcceptedVersion: string | null;
}

/**
 * B18 · versioned legal documents: public index and versions, the 14 days counted from the day
 * this installation first served a version, and the privacy-policy notice to the families.
 * Never edits an existing academy profile (other files share the database and use it).
 */
describe('B18 · legal document versions (e2e)', () => {
  let c: B13Context;
  const cron = (path: string) =>
    c.api.call('none', 'post', `/cron/${path}`).set('Authorization', `Bearer ${SECRET}`);

  beforeAll(async () => {
    // The first privacy policy a database sees is never announced: boot once with the real
    // catalog so this file's version is a NEW one (the files share the database).
    await (await createTestApp()).close();
    c = await b13Setup({ realSubscription: true, legalCatalog: CATALOG }, { CRON_SECRET: SECRET });
    if (!(await c.fx.db.academyProfile.findUnique({ where: { id: 1 } }))) {
      const res = await c.api.call('system', 'put', '/academy-profile').send(PROFILE);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
  });
  afterAll(async () => {
    await c.fx.db.emailOutbox.updateMany({
      where: { idempotencyKey: { startsWith: `legal-privacy:${CURRENT}:` }, status: 'PENDING' },
      data: { status: 'CANCELLED' },
    });
    await b13Teardown(c);
  });

  const preview = async (): Promise<PreviewDoc[]> => {
    const res = await c.api.call('system', 'get', '/legal/preview');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body;
  };

  it('boot records the versions in force (first time this installation serves them)', async () => {
    const rows = await c.fx.db.legalPublication.findMany({
      where: { version: CURRENT },
      orderBy: { documentId: 'asc' },
    });
    expect(rows.map((r) => r.documentId)).toEqual(['privacy', 'terms']);
    const t = rows.find((r) => r.documentId === 'terms');
    expect(t?.effectiveFrom.toISOString().slice(0, 10)).toBe(addDaysIso(today, -30));
    expect(limaToday(t?.firstSeenAt ?? new Date(0))).toBe(today);
    // the privacy policy is not the first one this database sees: families still to be told
    expect(rows.find((r) => r.documentId === 'privacy')?.familiesNotifiedAt).toBeNull();
    expect(await c.fx.db.legalPublication.count({ where: { version: NEXT } })).toBe(0);
  });

  it('public index, versions and any published version; DPA and bad versions are 404', async () => {
    const index = await c.api.call('none', 'get', '/legal');
    expect(index.status).toBe(200);
    expect(index.body).toEqual([
      {
        documentId: 'terms',
        title: terms.title,
        path: '/legal/terminos',
        version: CURRENT,
        effectiveFrom: addDaysIso(today, -30),
        available: true,
        upcoming: { version: NEXT, effectiveFrom: addDaysIso(today, 10) },
      },
      {
        documentId: 'privacy',
        title: privacy.title,
        path: '/legal/privacidad',
        version: CURRENT,
        effectiveFrom: today,
        available: true,
        upcoming: null,
      },
    ]);
    const list = await c.api.call('none', 'get', '/legal/terms/versions');
    expect(
      list.body.map((v: { version: string; status: string }) => [v.version, v.status]),
    ).toEqual([
      [NEXT, 'UPCOMING'],
      [CURRENT, 'CURRENT'],
      ['1.0', 'PREVIOUS'],
    ]);
    const current = await c.api.call('none', 'get', '/legal/terms');
    expect([current.body.version, current.body.changes]).toEqual([
      CURRENT,
      [`Cambio de prueba ${CURRENT}.`],
    ]);
    expect(current.body.lastAcceptedVersion).toBeNull();
    const old = await c.api.call('none', 'get', '/legal/terms/versions/1.0');
    expect([old.status, old.body.version]).toEqual([200, '1.0']);
    expect(old.body.content).toContain('Versión 1.0 · Vigente desde 22/11/2026');
    const next = await c.api.call('none', 'get', `/legal/terms/versions/${NEXT}`);
    expect(next.body.content).toContain(`Texto de prueba de la versión ${NEXT}.`);
    for (const path of [
      '/legal/terms/versions/999.999',
      '/legal/terms/versions/abc',
      '/legal/terms/versions/1.0.0',
      '/legal/dpa/versions',
      '/legal/dpa/versions/1.0',
      '/legal/cookies/versions',
    ]) {
      expect((await c.api.call('none', 'get', path)).status, path).toBe(404);
    }
  });

  it('a version dated before the deploy gets its full 14 days; accepted → nothing pending', async () => {
    if ((await c.fx.db.subscriptionLicense.count()) === 0) {
      const profile = await c.fx.db.academyProfile.findUniqueOrThrow({ where: { id: 1 } });
      const docs = await preview();
      const token = issueLicense({
        paidUntil: addDaysIso(today, 800),
        customer: `${profile.documentType}:${profile.documentNumber}`,
      });
      const acceptances = docs.map((d) => ({
        documentId: d.documentId,
        version: d.version,
        contentHash: d.contentHash,
      }));
      const res = await c.api
        .call('system', 'post', '/subscription/license')
        .send({ token, acceptances });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
    }
    const docs = await preview();
    const t = docs.find((d) => d.documentId === 'terms');
    expect(t).toMatchObject({ version: CURRENT, changes: [`Cambio de prueba ${CURRENT}.`] });
    if (!t?.accepted) {
      // dated 30 days ago, first served today: the deadline counts from today, never in the past
      const st = await c.api.call('site', 'get', '/subscription/status');
      expect(st.body).toMatchObject({ legalPending: true, state: 'ACTIVE' });
      expect(st.body.legalDeadline >= addDaysIso(today, 14)).toBe(true);
      const acceptances = docs
        .filter((d) => d.required && !d.accepted)
        .map((d) => ({ documentId: d.documentId, version: d.version, contentHash: d.contentHash }));
      const res = await c.api.call('system', 'post', '/legal/acceptances').send({ acceptances });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect(res.body.status.legalPending).toBe(false);
    }
    const after = await preview();
    expect(after.find((d) => d.documentId === 'terms')).toMatchObject({
      accepted: true,
      lastAcceptedVersion: CURRENT,
    });
    const list = await c.api.call('system', 'get', '/legal/acceptances');
    const mine = list.body.find(
      (a: { documentId: string; version: string }) =>
        a.documentId === 'terms' && a.version === CURRENT,
    );
    expect(mine?.title).toBe(terms.title);
  });

  it('new privacy policy: one email per guardian (one per address), once; never to the removed', async () => {
    const site = c.s1;
    const kept = await c.fx.student(site);
    const removed = await c.fx.student(site);
    await c.fx.db.student.update({ where: { id: removed }, data: { deletedAt: new Date() } });
    let primary = true;
    const guardian = async (name: string, email: string, studentId: string, deleted = false) => {
      const isPrimary = primary || studentId === removed;
      primary = false;
      const g = await c.fx.db.guardian.create({
        data: {
          firstName: name,
          lastName: `Apoderado ${c.fx.tag}`,
          documentNumber: String(randomInt(10_000_000, 100_000_000)),
          phone: '999000111',
          email,
          deletedAt: deleted ? new Date() : null,
          students: { create: { studentId, relationship: 'MOTHER', isPrimary } },
        },
        select: { id: true },
      });
      return g.id;
    };
    const mail = (n: string) => `b18-${n}-${c.fx.tag}@example.com`;
    const rosa = await guardian('Rosa', mail('rosa'), kept);
    const luis = await guardian('Luis', mail('luis'), kept);
    const twin = await guardian('Rosa2', mail('rosa'), kept); // same address as Rosa
    const gone = await guardian('Ana', mail('ana'), kept, true);
    const orphan = await guardian('Eva', mail('eva'), removed);

    const run = await cron('reminders');
    expect(run.status, JSON.stringify(run.body)).toBe(200);
    expect(run.body.privacyNotices).toBeGreaterThanOrEqual(2);
    const rows = await c.fx.db.emailOutbox.findMany({
      where: { relatedId: { in: [rosa, luis, twin, gone, orphan] } },
      select: {
        template: true,
        relatedId: true,
        toEmail: true,
        payload: true,
        idempotencyKey: true,
      },
    });
    expect(rows.map((r) => r.relatedId).sort()).toEqual([luis, rosa].sort());
    const rosaMail = rows.find((r) => r.relatedId === rosa);
    expect(rosaMail).toMatchObject({
      template: 'LEGAL_PRIVACY_UPDATE',
      toEmail: mail('rosa'),
      idempotencyKey: `legal-privacy:${CURRENT}:${rosa}`,
      payload: {
        guardianFirstName: 'Rosa',
        version: CURRENT,
        effectiveFrom: today,
        changes: [`Cambio de prueba ${CURRENT}.`],
        privacyUrl: 'http://localhost:3000/legal/privacidad',
      },
    });
    const pub = await c.fx.db.legalPublication.findUniqueOrThrow({
      where: { documentId_version: { documentId: 'privacy', version: CURRENT } },
    });
    expect(pub.familiesNotifiedAt).not.toBeNull();
    expect(pub.familiesNotified).toBe(run.body.privacyNotices);

    const again = await cron('reminders');
    expect(again.body.privacyNotices).toBe(0);
    expect(
      await c.fx.db.emailOutbox.count({ where: { relatedId: { in: [rosa, luis, twin] } } }),
    ).toBe(2);
  });
});
