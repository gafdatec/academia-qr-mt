import { addDaysIso, limaToday } from '@alq/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type B13Context, b13Setup, b13Teardown, charge } from './support/b13.js';
import { login } from './support/fixtures.js';
import { familyLogin, studentPayload } from './support/people.js';

describe('B13 · uniform deliveries (e2e)', () => {
  let c: B13Context;
  const today = limaToday();

  beforeAll(async () => {
    c = await b13Setup();
  });
  afterAll(() => b13Teardown(c));

  const deliver = (who: string, studentId: string, body: Record<string, unknown> = {}) =>
    c.api
      .call(who, 'post', `/students/${studentId}/uniform-deliveries`)
      .send({ items: 'Camiseta, short y medias · talla 12', ...body });
  const list = (who: string, studentId: string) =>
    c.api.call(who, 'get', `/students/${studentId}/uniform-deliveries`);

  it('pending → delivered → revoked: one live delivery per charge, shown on the charge', async () => {
    const s = await c.api.createStudent('site', studentPayload(c.fx.tag));
    expect((await list('site', s.id)).body).toMatchObject({ status: 'NONE', deliveries: [] });
    const uniform = await charge(c.api, 'site', { studentId: s.id });
    const chargeId = uniform.body.id as string;
    expect(uniform.body.uniformDelivery).toBeNull();
    const pending = await list('site', s.id);
    expect([pending.body.status, pending.body.pendingCharges]).toEqual([
      'PENDING',
      [{ id: chargeId, description: 'Uniforme completo', balance: '100.00' }],
    ]);

    // Delivered with the balance still owed: the delivery does not depend on the payment.
    const done = await deliver('site', s.id, {
      chargeId,
      receivedBy: 'Rosa Quispe (mamá)',
      notes: 'Falta el buzo',
    });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(done.body).toMatchObject({
      chargeId,
      deliveredOn: today,
      receivedBy: 'Rosa Quispe (mamá)',
      notes: 'Falta el buzo',
      revokedAt: null,
    });
    expect(done.body.deliveredBy.id).toBe(c.userIds.site);
    const again = await deliver('site', s.id, { chargeId });
    expect([again.status, again.body.code]).toEqual([409, 'UNIFORM_ALREADY_DELIVERED']);
    expect((await list('site', s.id)).body).toMatchObject({
      status: 'DELIVERED',
      pendingCharges: [],
    });
    const dto = await c.api.call('site', 'get', `/charges/${chargeId}`);
    expect(dto.body.uniformDelivery).toEqual({ id: done.body.id, deliveredOn: today });

    const revoke = (who: string) =>
      c.api
        .call(who, 'post', `/uniform-deliveries/${done.body.id}/revoke`)
        .send({ reason: 'Se registró en el alumno equivocado' });
    expect((await revoke('other')).status).toBe(404);
    expect((await revoke('general')).body.code).toBe('READ_ONLY_ROLE');
    const revoked = await revoke('site');
    expect([revoked.status, revoked.body.revokedAt !== null]).toEqual([200, true]);
    const twice = await revoke('site');
    expect([twice.status, twice.body.code]).toEqual([409, 'DELIVERY_REVOKED']);
    expect((await list('site', s.id)).body.status).toBe('PENDING');
    // After the revocation the same charge can be delivered again.
    expect((await deliver('site', s.id, { chargeId })).status).toBe(201);

    const audit = await c.fx.db.auditLog.findFirst({
      where: { action: 'UNIFORM_DELIVERED', entityId: done.body.id },
    });
    expect(JSON.stringify(audit?.after)).not.toContain('Rosa');
  });

  it('validation and scope: dates, foreign charges, other sites, families read without notes', async () => {
    const s = await c.api.createStudent('site', studentPayload(c.fx.tag));
    const twin = await c.api.createStudent('site', studentPayload(c.fx.tag));
    const foreign = (await charge(c.api, 'site', { studentId: twin.id })).body.id as string;
    const monthly = (
      await charge(c.api, 'site', { studentId: s.id, concept: 'OTHER', description: 'Torneo' })
    ).body.id as string;

    expect((await deliver('site', s.id, { deliveredOn: addDaysIso(today, 1) })).status).toBe(400);
    expect((await deliver('site', s.id, { chargeId: foreign })).status).toBe(400);
    expect((await deliver('site', s.id, { chargeId: monthly })).status).toBe(400);
    expect((await deliver('site', s.id, { items: 'x' })).status).toBe(400);
    expect((await deliver('other', s.id)).status).toBe(404);
    expect((await deliver('general', s.id)).body.code).toBe('READ_ONLY_ROLE');
    expect((await list('other', s.id)).status).toBe(404);

    // Without a charge (uniform included in the enrollment fee).
    const free = await deliver('site', s.id, { notes: 'Nota interna' });
    expect([free.status, free.body.chargeId]).toEqual([201, null]);

    const guardianId = s.guardians[0]?.guardianId ?? '';
    const family = await familyLogin(c.fx, c.app, login, 'guardian', guardianId, `g-${c.fx.tag}`);
    c.api.sessions.guardian = family.session;
    const seen = await list('guardian', s.id);
    expect(seen.status).toBe(200);
    expect(seen.body.deliveries[0]).toMatchObject({ notes: null, deliveredBy: null });
    expect(seen.body.deliveries[0].items).toContain('Camiseta');
    expect((await deliver('guardian', s.id)).status).toBe(403);
    expect((await list('guardian', twin.id)).status).toBe(404);
  });
});
