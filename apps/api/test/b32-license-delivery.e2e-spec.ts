import { randomUUID } from 'node:crypto';
import { addDaysIso, limaToday, parseLicense, sealLicense } from '@alq/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LicenseDeliveryFetcher } from '../src/modules/subscription/license-delivery.service.js';
import { type B13Context, b13Setup, b13Teardown } from './support/b13.js';
import { issueLicense, TEST_INSTANCE_ID } from './support/subscription.js';

const SECRET = 'cron-secret-b32-e2e-0123456789abcdefghijkl';
/** Delivery token of the e2e installation (what the Panel Acadexy derives; TEST ONLY). */
const DELIVERY_TOKEN = 'ZTJlLW9ubHktZGVsaXZlcnktdG9rZW4tMDEyMzQ1Njc';
/** Same legal profile as b17-license (the profile is one row shared by every e2e file). */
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
const far = () => addDaysIso(limaToday(), 800);

/** What the site answers; each test sets it. POSTs (acks) are recorded. */
let site: { status: number; body: string } = { status: 404, body: '{"ok":false}' };
const acks: unknown[] = [];
const calls: { url: string; method: string; token: string }[] = [];
const fetcher: LicenseDeliveryFetcher = async (url, req) => {
  calls.push({ url, method: req.method, token: req.token });
  if (req.method === 'POST') {
    acks.push(JSON.parse(req.body ?? '{}'));
    return { status: 200, body: '{"ok":true,"stored":true}' };
  }
  return site;
};
const publish = async (license: string) => {
  const p = parseLicense(license)?.payload;
  if (!p) throw new Error('test license must parse');
  const envelope = await sealLicense({
    license,
    deliveryToken: DELIVERY_TOKEN,
    instanceId: TEST_INSTANCE_ID,
    licenseId: p.licenseId,
    issuedAt: p.issuedAt,
  });
  site = { status: 200, body: JSON.stringify({ ok: true, envelope }) };
  return p.licenseId;
};

/**
 * B32 · automatic delivery (decision 66): the daily maintenance job pulls the license sealed by
 * the Panel Acadexy, activates it like LICENSE_TOKEN and tells the site. The site is a fake
 * (no network); licenses come from the real issue-license.mjs with the e2e key.
 */
describe('B32 · license delivery in the maintenance job (e2e)', () => {
  let c: B13Context;
  const maintenance = async () => {
    const res = await request(c.app.getHttpServer())
      .post('/api/v1/cron/maintenance')
      .set('Authorization', `Bearer ${SECRET}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.license as {
      result: string;
      licenseId: string | null;
      code: string | null;
      acknowledged: boolean;
    };
  };

  beforeAll(async () => {
    c = await b13Setup(
      { realSubscription: true, licenseFetcher: fetcher },
      { CRON_SECRET: SECRET, LICENSE_DELIVERY_TOKEN: DELIVERY_TOKEN },
    );
    const res = await c.api.call('system', 'put', '/academy-profile').send(PROFILE);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });
  afterAll(() => b13Teardown(c));

  it('nothing published: NONE, no ack; the token travels only in the header', async () => {
    expect(await maintenance()).toEqual({
      result: 'NONE',
      licenseId: null,
      code: null,
      acknowledged: false,
    });
    expect(calls.at(-1)).toMatchObject({
      url: `https://acadexy.app/api/licencia?instance=${TEST_INSTANCE_ID}`,
      method: 'GET',
      token: DELIVERY_TOKEN,
    });
    expect(acks).toHaveLength(0);
  });

  it('activates the delivered license (audited as DELIVERY) and acknowledges it once more as UNCHANGED', async () => {
    const token = issueLicense({ paidUntil: far(), customer: CUSTOMER, licenseId: randomUUID() });
    const licenseId = await publish(token);
    expect(await maintenance()).toEqual({
      result: 'ACTIVATED',
      licenseId,
      code: null,
      acknowledged: true,
    });
    const row = await c.fx.db.subscriptionLicense.findFirst({ where: { licenseId } });
    expect(row?.token).toBe(token);
    expect(row?.activatedById).toBeNull();
    const audit = await c.fx.db.auditLog.findFirst({
      where: { entity: 'subscription_license', entityId: row?.id },
    });
    expect((audit?.after as { source?: string })?.source).toBe('DELIVERY');
    expect(JSON.stringify(audit?.after)).not.toContain(token);
    expect((await maintenance()).result).toBe('UNCHANGED');
    expect(acks.slice(-2)).toEqual([
      { licenseId, result: 'ACTIVATED', code: null },
      { licenseId, result: 'UNCHANGED', code: null },
    ]);
  });

  it('refuses a license of another installation and says why', async () => {
    const token = issueLicense({
      instance: 'otra-academia',
      paidUntil: far(),
      customer: CUSTOMER,
      licenseId: randomUUID(),
    });
    const licenseId = await publish(token);
    expect(await maintenance()).toEqual({
      result: 'REJECTED',
      licenseId,
      code: 'LICENSE_INSTANCE_MISMATCH',
      acknowledged: true,
    });
    expect(await c.fx.db.subscriptionLicense.count({ where: { licenseId } })).toBe(0);
  });

  it('a site that is down never breaks the maintenance job', async () => {
    site = { status: 503, body: '{}' };
    expect((await maintenance()).result).toBe('UNAVAILABLE');
  });
});
