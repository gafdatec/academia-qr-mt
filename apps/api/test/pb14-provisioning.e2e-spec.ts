// PB14 · the Panel Acadexy manages the academies of a pool with signed requests.
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyAcademyFile } from '@alq/database';
import {
  ACADEMY_HEADER,
  academyOrigin,
  type ProvisionAcademy,
  type ProvisionedState,
} from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, type MockInstance, vi } from 'vitest';
import { MAIL_PROVIDER, type MailProvider } from '../src/infra/mail/mail-provider.js';
import { RedisService } from '../src/infra/redis/redis.service.js';
import { createAcademy, dropAcademy } from './support/academies.js';
import { ownerDatabaseUrl } from './support/app-role.js';
import { createTestApp } from './support/create-test-app.js';
import { ORIGIN } from './support/fixtures.js';
import { PANEL_PUBLIC_KEY, PanelClient } from './support/provisioning.js';

const tag = randomBytes(3).toString('hex');
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), randomBytes(64)]);

const TRIAL: ProvisionedState = {
  status: 'TRIAL',
  plan: null,
  studentLimit: null,
  paidUntil: null,
  addons: { whatsappApi: false, paymentGateway: false },
  emailsEnabled: true,
};
const PAID: ProvisionedState = {
  ...TRIAL,
  status: 'ACTIVE',
  plan: 'STANDARD',
  studentLimit: 250,
  paidUntil: '2099-01-31',
};

const input = (name: string, o: Partial<ProvisionAcademy> = {}): ProvisionAcademy => ({
  academyId: randomUUID(),
  slug: `pb14-${name}-${tag}`,
  signupId: null,
  brand: {
    name: `Academia PB14 ${name}`,
    shortName: 'PB14',
    initials: 'PB',
    subtitle: null,
    primaryColor: '#C8102E',
    province: 'Huancayo',
    replyTo: 'hola@pb14.example',
  },
  admin: { fullName: 'Ana María Ríos Paz', email: `Ana-${name}@Test.local` },
  profile: {
    customerType: 'PERSON',
    legalName: 'Ana María Ríos Paz',
    documentType: 'DNI',
    documentNumber: String(10_000_000 + (randomBytes(4).readUInt32BE() % 80_000_000)),
    address: 'Av. Los Andes 123, Huancayo, Junín',
    email: 'ana@example.com',
    phone: '999888777',
  },
  state: TRIAL,
  ...o,
});

describe('PB14 · provisioning by the Panel (pool, e2e)', () => {
  let app: NestExpressApplication;
  let owner: pg.Client;
  let panel: PanelClient;
  let send: MockInstance<MailProvider['send']>;
  let storage: string;

  const clean = async () => {
    const { rows } = await owner.query<{ id: string }>(
      `SELECT id FROM academies WHERE slug LIKE 'pb14-%'`,
    );
    for (const row of rows) await dropAcademy(owner, row.id);
    await owner.query(`DELETE FROM trial_signups WHERE slug LIKE 'pb14-%'`);
  };
  const brandOf = (slug: string) =>
    request(app.getHttpServer()).get('/api/v1/academy/brand').set(ACADEMY_HEADER, slug);
  const create = async (name: string, o: Partial<ProvisionAcademy> = {}) => {
    const body = input(name, o);
    const res = await panel.send('POST', '', body);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return { body, id: res.body.academy.id as string, slug: body.slug, res };
  };

  beforeAll(async () => {
    storage = await mkdtemp(join(tmpdir(), 'alq-pb14-'));
    app = await createTestApp(
      {
        TENANCY_MODE: 'pool',
        PROVISIONING_PUBLIC_KEY: PANEL_PUBLIC_KEY,
        STORAGE_DRIVER: 'local',
        STORAGE_LOCAL_DIR: storage,
      },
      [],
      { realSubscription: true },
    );
    panel = new PanelClient(app, academyOrigin(ORIGIN, 'app'));
    owner = new pg.Client({ connectionString: ownerDatabaseUrl() });
    await owner.connect();
    await clean();
    send = vi.spyOn(app.get<MailProvider>(MAIL_PROVIDER), 'send');
  }, 60_000);

  afterAll(async () => {
    await clean();
    await owner?.end();
    await app?.close();
    await rm(storage, { recursive: true, force: true });
  });

  it('refuses whatever the Panel did not sign exactly like it arrives', async () => {
    const plain = await request(app.getHttpServer()).get('/api/v1/provisioning/academies');
    expect([plain.status, plain.body.code]).toEqual([401, 'UNAUTHORIZED']);
    const now = Math.floor(Date.now() / 1000);
    const body = input('never');
    const cases = {
      'another pool': await panel.send('GET', '', undefined, { audience: 'https://app.other.pe' }),
      'another route': await panel.send('GET', '', undefined, { signedPath: '/api/v1/x' }),
      'another method': await panel.send('GET', '', undefined, { signedMethod: 'POST' }),
      'another body': await panel.send('POST', '', body, { signedBody: Buffer.from('{}') }),
      'another query': await panel.send('GET', '?a=1', undefined, {
        signedPath: '/api/v1/provisioning/academies',
      }),
      old: await panel.send('GET', '', undefined, { timestamp: now - 400 }),
      future: await panel.send('GET', '', undefined, { timestamp: now + 400 }),
      'a body no parser reads': await panel.send('POST', '', body, {
        type: 'text/plain',
        signedBody: Buffer.alloc(0),
      }),
    };
    for (const [name, res] of Object.entries(cases))
      expect([name, res.status]).toEqual([name, 401]);
    const { rows } = await owner.query(`SELECT 1 FROM academies WHERE slug = $1`, [body.slug]);
    expect(rows).toEqual([]);
  });

  it('a signature works once; without Redis nothing is accepted', async () => {
    const nonce = randomBytes(16).toString('base64url');
    expect((await panel.send('GET', '', undefined, { nonce })).status).toBe(200);
    expect((await panel.send('GET', '', undefined, { nonce })).status).toBe(401);
    const set = vi
      .spyOn(app.get(RedisService).client, 'set')
      .mockRejectedValue(new Error('redis down'));
    try {
      expect((await panel.send('GET', '')).status).toBe(503);
    } finally {
      set.mockRestore();
    }
  });

  it('B42 · the closed internal academy of a pool is never shown to the Panel', async () => {
    const { rowCount } = await owner.query(
      `INSERT INTO academies (id, slug, name, status, updated_at)
       VALUES (gen_random_uuid(), 'pool-interno', 'Reserva', 'DELETING', now())`,
    );
    expect(rowCount).toBe(1);
    try {
      const list = (await panel.send('GET', '')).body.items as { slug: string }[];
      expect(list.length).toBeGreaterThan(0);
      expect(list.map((a) => a.slug)).not.toContain('pool-interno');
    } finally {
      await owner.query(
        `DELETE FROM subscription_state WHERE academy_id IN (SELECT id FROM academies WHERE slug = 'pool-interno')`,
      );
      await owner.query(
        `DELETE FROM whatsapp_settings WHERE academy_id IN (SELECT id FROM academies WHERE slug = 'pool-interno')`,
      );
      await owner.query(`DELETE FROM academies WHERE slug = 'pool-interno'`);
    }
  });

  it('off without the key, and a dedicated installation refuses to have it', async () => {
    const off = await createTestApp({ TENANCY_MODE: 'pool' });
    try {
      const res = await new PanelClient(off, academyOrigin(ORIGIN, 'app')).send('GET', '');
      expect(res.status).toBe(503);
    } finally {
      await off.close();
    }
    await expect(createTestApp({ PROVISIONING_PUBLIC_KEY: PANEL_PUBLIC_KEY })).rejects.toThrow(
      /PROVISIONING_PUBLIC_KEY/,
    );
  });

  it('creates the academy with its administrator, mails the link and is idempotent', async () => {
    const slug = `pb14-a-${tag}`;
    expect((await brandOf(slug)).status).toBe(404); // cached as missing
    const { body, id, res } = await create('a');
    expect(res.body).toMatchObject({
      created: true,
      accessEmailSent: true,
      academy: { slug, status: 'TRIAL', plan: null, students: 0, primaryColor: '#c8102e' },
    });
    const days = (Date.parse(res.body.academy.trialEndsAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7);
    expect((await brandOf(slug)).body.name).toBe('Academia PB14 a');

    const mail = send.mock.calls.at(-1)?.[0];
    expect(mail).toMatchObject({ template: 'ACADEMY_ACCESS', to: { email: 'ana-a@test.local' } });
    const token = /restablecer-contrasena\?token=([\w-]+)/.exec(mail?.text ?? '')?.[1];
    const reset = await request(app.getHttpServer())
      .post('/api/v1/auth/password/reset')
      .set(ACADEMY_HEADER, slug)
      .send({ token, newPassword: `Clave-${tag}-2026!` });
    expect(reset.status, JSON.stringify(reset.body)).toBe(204);
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set(ACADEMY_HEADER, slug)
      .send({ username: 'ana-a@test.local', password: `Clave-${tag}-2026!` });
    expect(login.status).toBe(200);

    const mails = send.mock.calls.length;
    const again = await panel.send('POST', '', body);
    expect(again.body).toMatchObject({ created: false, accessEmailSent: false, academy: { id } });
    expect(send.mock.calls.length).toBe(mails);

    const taken = await panel.send('POST', '', { ...input('a'), academyId: randomUUID() });
    expect([taken.status, taken.body.reason]).toEqual([409, 'SLUG_TAKEN']);
    const reserved = await panel.send('POST', '', { ...input('x'), slug: 'panel' });
    expect([reserved.status, reserved.body.reason]).toEqual([409, 'SLUG_TAKEN']);
  });

  it('a pending trial of the same signup gives way to the academy', async () => {
    const signupId = randomUUID();
    const slug = `pb14-s-${tag}`;
    await owner.query(
      `INSERT INTO trial_signups (id, slug, token_hash, email_hash, data, expires_at)
       VALUES ($1, $2, $3, $3, '{}', now() + interval '1 hour')`,
      [signupId, slug, randomBytes(32).toString('hex')],
    );
    const other = await panel.send('POST', '', input('s'));
    expect(other.body.reason).toBe('SLUG_TAKEN');
    const { id } = await create('s', { signupId });
    const repeated = await panel.send('POST', '', { ...input('s2'), signupId });
    expect(repeated.body).toMatchObject({ created: false, academy: { id, signupId } });
  });

  it('plan and suspension count from the next request; the academy sees who did it', async () => {
    const { id, slug } = await create('p');
    const state = async (s: ProvisionedState) => {
      const res = await panel.send('PUT', `/${id}/state`, s);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return res.body;
    };
    expect(await state(PAID)).toMatchObject({
      status: 'ACTIVE',
      plan: 'STANDARD',
      suspendedAt: null,
    });
    const suspended = await state({ ...PAID, status: 'SUSPENDED', emailsEnabled: false });
    expect(suspended.suspendedAt).not.toBeNull();
    expect(await state({ ...PAID, status: 'SUSPENDED', emailsEnabled: false })).toEqual(suspended);
    const { rows } = await owner.query(
      `SELECT actor_id, before, after FROM audit_logs
       WHERE academy_id = $1 AND entity = 'academy' AND action = 'UPDATE' ORDER BY created_at, id`,
      [id],
    );
    expect(rows).toHaveLength(2); // the repeated order left no trace
    expect(rows[1]).toEqual({
      actor_id: null,
      before: { status: 'ACTIVE', emailsEnabled: true },
      after: { status: 'SUSPENDED', emailsEnabled: false },
    });
    expect((await brandOf(slug)).status).toBe(200);

    for (const bad of [
      { ...PAID, paidUntil: null },
      { ...TRIAL, status: 'ACTIVE' },
      { ...PAID, status: 'TRIAL' },
      { ...PAID, status: 'DELETING' },
      { ...PAID, extra: 1 },
    ]) {
      expect((await panel.send('PUT', `/${id}/state`, bad)).status).toBe(400);
    }
    expect((await panel.send('PUT', `/${randomUUID()}/state`, PAID)).status).toBe(404);
  });

  it('brand and logo: visible at once, only its own files, the old one removed', async () => {
    const { id, slug, body } = await create('l');
    const brand = { ...body.brand, name: 'Nombre Nuevo', primaryColor: '#0066FD' };
    expect((await panel.send('PUT', `/${id}/brand`, brand)).status).toBe(200);
    expect((await brandOf(slug)).body).toMatchObject({ name: 'Nombre Nuevo', logo: null });

    const files = () => readdir(join(storage, 'student-photos/academies', id, 'brand'));
    const put = (bytes: Buffer, type = 'image/png') =>
      panel.send('PUT', `/${id}/logo`, bytes, { type });
    expect((await put(PNG)).body.hasLogo).toBe(true);
    const [first] = await files();
    expect((await brandOf(slug)).body.logo.src).toMatch(/\?v=[a-f0-9]{8}$/);
    expect((await put(Buffer.concat([PNG, PNG]))).status).toBe(200);
    const now = await files();
    expect(now).toHaveLength(1);
    expect(now).not.toContain(first);

    expect((await put(Buffer.from('<svg onload=alert(1)>'))).body.code).toBe('INVALID_IMAGE');
    expect((await put(Buffer.concat([PNG, Buffer.alloc(512_000)]))).body.code).toBe(
      'INVALID_IMAGE',
    );
    expect((await panel.send('DELETE', `/${id}/logo`)).body.hasLogo).toBe(false);
    expect(await files()).toEqual([]);
  });

  it('a new access link goes to the administrator, never to the Panel', async () => {
    const { id } = await create('m');
    const res = await panel.send('POST', `/${id}/access-link`);
    expect(res.body).toEqual({ sent: true });
    expect(send.mock.calls.at(-1)?.[0]).toMatchObject({ to: { email: 'ana-m@test.local' } });
    send.mockRejectedValueOnce(new Error('mail down'));
    expect((await panel.send('POST', `/${id}/access-link`)).body).toEqual({ sent: false });
    await owner.query(`UPDATE users SET status = 'INACTIVE' WHERE academy_id = $1`, [id]);
    expect((await panel.send('POST', `/${id}/access-link`)).body.reason).toBe('NO_ADMIN');
  });

  it('copy → mark → delete: only with the mark, the name and a copy that matches', async () => {
    const { id, slug } = await create('d');
    const neighbour = await createAcademy(owner, `pb14-n-${tag}`);
    await panel.send('PUT', `/${id}/logo`, PNG, { type: 'image/png' });
    const folder = join(storage, 'student-photos/academies', id);

    const tables = async (query = '') => {
      const res = await panel.send('GET', `/${id}/export${query}`);
      expect([res.status, res.headers['content-type']]).toEqual([200, 'application/gzip']);
      const path = join(storage, `${randomUUID()}.gz`);
      await writeFile(path, res.body as Buffer);
      return verifyAcademyFile(path);
    };
    const copy = await tables();
    expect(copy.header).toMatchObject({ academyId: id, slug, redacted: false });
    expect(copy.trailer.tables.users?.rows).toBe(1);
    expect(Object.keys(copy.trailer.tables)).not.toContain('password_reset_tokens');
    expect((await tables('?redact=1')).header.redacted).toBe(true);

    const purge = (body: object) => panel.send('POST', `/${id}/purge`, body);
    const early = await purge({ slug, copy: copy.trailer.tables });
    expect([early.status, early.body.reason]).toEqual([409, 'NOT_DELETING']);

    expect((await panel.send('POST', `/${id}/deletion`)).body.status).toBe('DELETING');
    expect((await brandOf(slug)).status).toBe(404);
    expect((await panel.send('PUT', `/${id}/state`, PAID)).body.reason).toBe('DELETING');
    expect((await panel.send('DELETE', `/${id}/deletion`)).body.status).toBe('SUSPENDED');
    expect((await brandOf(slug)).status).toBe(200);
    await panel.send('POST', `/${id}/deletion`);

    expect((await purge({ slug: `pb14-n-${tag}`, copy: null })).status).toBe(404);
    await owner.query(`UPDATE users SET first_name = 'Otra' WHERE academy_id = $1`, [id]);
    expect((await purge({ slug, copy: copy.trailer.tables })).body.reason).toBe('COPY_MISMATCH');
    expect(existsSync(folder)).toBe(true);

    const res = await purge({ slug, copy: (await tables()).trailer.tables });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.rows).toBeGreaterThan(3);
    expect(existsSync(folder)).toBe(false);
    expect((await panel.send('GET', `/${id}`)).status).toBe(404);
    const left = await owner.query(`SELECT id FROM academies WHERE id = ANY($1)`, [
      [id, neighbour],
    ]);
    expect(left.rows).toEqual([{ id: neighbour }]);
  });
});
