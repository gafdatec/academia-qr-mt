import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type B13Context, b13Setup, b13Teardown, charge } from './support/b13.js';
import { studentPayload } from './support/people.js';

/** F15: `GET /students?uniform=pending` (filter "Uniforme pendiente" of the students list). */
describe('F15 · students with a pending uniform (e2e)', () => {
  let c: B13Context;

  beforeAll(async () => {
    c = await b13Setup();
  });
  afterAll(() => b13Teardown(c));

  const ids = async (who: string, query: string) => {
    const res = await c.api.call(who, 'get', `/students?${query}&pageSize=100`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return (res.body.items as Array<{ id: string }>).map((s) => s.id);
  };

  it('lists only students with a uniform charge in force and no live delivery', async () => {
    const q = `q=${encodeURIComponent(`S ${c.fx.tag}`)}`;
    const pending = await c.api.createStudent('site', studentPayload(c.fx.tag));
    const delivered = await c.api.createStudent('site', studentPayload(c.fx.tag));
    const waived = await c.api.createStudent('site', studentPayload(c.fx.tag));
    const nothing = await c.api.createStudent('site', studentPayload(c.fx.tag));

    await charge(c.api, 'site', { studentId: pending.id });
    const handed = (await charge(c.api, 'site', { studentId: delivered.id })).body.id as string;
    const done = await c.api
      .call('site', 'post', `/students/${delivered.id}/uniform-deliveries`)
      .send({ chargeId: handed, items: 'Uniforme completo' });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    const exempt = (await charge(c.api, 'site', { studentId: waived.id })).body.id as string;
    const waive = await c.api
      .call('site', 'post', `/charges/${exempt}/waive`)
      .send({ reason: 'Uniforme donado por el club' });
    expect(waive.status, JSON.stringify(waive.body)).toBe(200);

    const all = await ids('site', q);
    expect(all).toEqual(expect.arrayContaining([pending.id, delivered.id, waived.id, nothing.id]));
    expect(await ids('site', `${q}&uniform=pending`)).toEqual([pending.id]);

    // A revoked delivery makes the uniform pending again.
    const revoke = await c.api
      .call('site', 'post', `/uniform-deliveries/${done.body.id}/revoke`)
      .send({ reason: 'Se registró por error' });
    expect(revoke.status, JSON.stringify(revoke.body)).toBe(200);
    expect((await ids('site', `${q}&uniform=pending`)).sort()).toEqual(
      [pending.id, delivered.id].sort(),
    );

    // Same scope as the list: another site's admin sees none of them; the reader sees them.
    expect(await ids('other', `${q}&uniform=pending`)).toEqual([]);
    expect((await ids('general', `${q}&uniform=pending`)).length).toBe(2);
  });

  it('rejects unknown values with 400', async () => {
    const res = await c.api.call('site', 'get', '/students?uniform=delivered');
    expect([res.status, res.body.code]).toEqual([400, 'VALIDATION_FAILED']);
  });
});
