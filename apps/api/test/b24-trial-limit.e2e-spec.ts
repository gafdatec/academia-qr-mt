import { TRIAL_STUDENT_LIMIT } from '@alq/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SubscriptionService } from '../src/modules/subscription/subscription.service.js';
import { type B13Context, b13Setup, b13Teardown } from './support/b13.js';
import { studentPayload } from './support/people.js';

/**
 * B24 · the free trial has the Básico limit (decision 52). The e2e database is shared by every
 * suite (hundreds of students, maybe a license from b17-license), so this suite spies the
 * license in force as "none" and, for the writes, sets a trial limit far from the students already
 * counted (other suites add and remove students in parallel); the real 80 is checked by the
 * unit tests (`trial-limit.spec.ts`).
 */
describe('B24 · student limit of the free trial (e2e)', () => {
  let c: B13Context;
  let sub: SubscriptionService;
  beforeAll(async () => {
    c = await b13Setup({ realSubscription: true });
    sub = c.app.get(SubscriptionService);
  });
  afterAll(() => b13Teardown(c));
  afterEach(async () => {
    vi.restoreAllMocks();
    await sub.invalidate();
  });

  const counted = () =>
    c.fx.db.student.count({ where: { deletedAt: null, status: { in: ['ACTIVE', 'SUSPENDED'] } } });
  const inTrial = () => vi.spyOn(sub, 'licenseIn').mockResolvedValue(null);

  it('status in the trial: plan null and the trial limit (Básico, 80)', async () => {
    const real = await sub.load();
    vi.spyOn(sub, 'snapshot').mockResolvedValue({ ...real, license: null });
    vi.spyOn(sub, 'trialStudentLimit').mockReturnValue(TRIAL_STUDENT_LIMIT);
    const res = await c.api.call('site', 'get', '/subscription/status');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ plan: null, paidUntil: null, studentLimit: 80 });
    expect(res.body.atLimit).toBe(res.body.studentsUsed >= 80);
  });

  it('create in a full trial → 409 PLAN_STUDENT_LIMIT with trial: true; nothing written', async () => {
    inTrial();
    vi.spyOn(sub, 'trialStudentLimit').mockReturnValue(0); // full whatever other suites do
    const payload = studentPayload(c.fx.tag);
    const res = await c.api.call('site', 'post', '/students').send(payload);
    expect([res.status, res.body.code], JSON.stringify(res.body)).toEqual([
      409,
      'PLAN_STUDENT_LIMIT',
    ]);
    expect(res.body.trial).toBe(true);
    expect(res.body.detail).toMatch(/free trial/);
    expect(await c.fx.db.student.count({ where: { documentNumber: payload.documentNumber } })).toBe(
      0,
    );
  });

  it('create with room left in the trial works', async () => {
    inTrial();
    vi.spyOn(sub, 'trialStudentLimit').mockReturnValue((await counted()) + 1000);
    await c.api.createStudent('site', studentPayload(c.fx.tag));
  });

  it('a license limit is not the trial: the rejection says trial: false', async () => {
    const real = await sub.load();
    vi.spyOn(sub, 'licenseIn').mockResolvedValue({
      id: 'b24',
      licenseId: 'b24-license',
      plan: 'STANDARD',
      studentLimit: 0,
      period: 'MONTHLY',
      startsAt: real.trialStartedOn,
      paidUntil: '2100-01-01',
      graceDays: 7,
      issuedAt: new Date().toISOString(),
    });
    const res = await c.api.call('site', 'post', '/students').send(studentPayload(c.fx.tag));
    expect([res.status, res.body.code, res.body.trial]).toEqual([409, 'PLAN_STUDENT_LIMIT', false]);
  });
});
