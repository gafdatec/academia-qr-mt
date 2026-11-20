import { addDaysIso } from '@alq/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  classDay,
  enrolledStudent,
  PAST_START,
  qrOf,
  scan,
  setLimaTime,
  uuidv7,
} from './support/attendance.js';
import { type B13Context, b13Setup, b13Teardown } from './support/b13.js';
import { createGroup, enroll } from './support/catalog.js';
import { lima } from './support/offline.js';
import { studentPayload } from './support/people.js';

/**
 * Client report (16-nov-2026): "quitamos la matrícula a un alumno, pero su QR descargado al
 * celular igualmente pasó asistencia". A student without an enrollment in force never checks
 * in, by QR or by hand, and the scanner gets a specific code for its red alert.
 */
describe('B13 · a student who is not enrolled cannot check in (e2e)', () => {
  let c: B13Context;
  const day = classDay();

  beforeAll(async () => {
    c = await b13Setup();
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => b13Teardown(c));

  const attendances = (studentId: string) => c.fx.db.attendance.count({ where: { studentId } });
  const manual = (studentId: string, groupId: string, extra: Record<string, unknown> = {}) =>
    c.api.call('site', 'post', '/attendance').send({
      studentId,
      groupId,
      status: 'PRESENT',
      notes: 'Registro manual',
      clientRef: uuidv7(),
      ...extra,
    });

  it('"Finalizar matrícula" and then the saved QR: 409 STUDENT_NOT_ENROLLED, nothing recorded', async () => {
    const e = await enrolledStudent(c.api, c.fx, 'site');
    const qr = await qrOf(c.api, 'site', e.student.id); // the QR saved on the family phone
    const ended = await c.api.call('site', 'post', `/enrollments/${e.enrollmentId}/end`).send({});
    expect([ended.status, ended.body.status]).toEqual([200, 'ENDED']);
    const row = await c.fx.db.enrollment.findUniqueOrThrow({ where: { id: e.enrollmentId } });
    expect(row.endedAt).not.toBeNull();

    setLimaTime(c.app, day.date, '16:05');
    const res = await scan(c.api, 'site', qr);
    expect([res.status, res.body.code]).toEqual([409, 'STUDENT_NOT_ENROLLED']);
    expect(res.body.student).toMatchObject({ id: e.student.id });
    expect(res.body.todaySlots).toBeUndefined(); // not the "no class now" answer
    const byHand = await manual(e.student.id, e.group.id);
    expect([byHand.status, byHand.body.code]).toEqual([409, 'NOT_ENROLLED']);
    expect(await attendances(e.student.id)).toBe(0);
  });

  it('never enrolled, or enrolled from a later date: 409 with the start date when there is one', async () => {
    const never = await c.api.createStudent('site', studentPayload(c.fx.tag));
    setLimaTime(c.app, day.date, '16:05');
    const a = await scan(c.api, 'site', await qrOf(c.api, 'site', never.id));
    expect([a.status, a.body.code, a.body.startsOn]).toEqual([
      409,
      'STUDENT_NOT_ENROLLED',
      undefined,
    ]);
    vi.restoreAllMocks();

    const later = await c.api.createStudent('site', studentPayload(c.fx.tag));
    const group = await createGroup(c.api, 'site', undefined);
    const startsOn = addDaysIso(day.date, 7);
    await enroll(c.api, 'site', undefined, {
      studentId: later.id,
      groupId: group.id,
      startDate: startsOn,
    });
    setLimaTime(c.app, day.date, '16:05');
    const b = await scan(c.api, 'site', await qrOf(c.api, 'site', later.id));
    expect([b.status, b.body.code, b.body.startsOn]).toEqual([
      409,
      'STUDENT_NOT_ENROLLED',
      startsOn,
    ]);
    expect(await attendances(later.id)).toBe(0);
  });

  it('one of two enrollments ended: the other group still works; enrolled but early = NO_CLASS_NOW', async () => {
    const e = await enrolledStudent(c.api, c.fx, 'site');
    const second = await createGroup(c.api, 'site', undefined, {
      schedules: [
        { weekday: 'MONDAY', startTime: '18:00', endTime: '19:00', location: 'Cancha 2' },
      ],
    });
    await enroll(c.api, 'site', undefined, {
      studentId: e.student.id,
      groupId: second.id,
      startDate: PAST_START(),
    });
    await c.api.call('site', 'post', `/enrollments/${e.enrollmentId}/end`).send({});
    const qr = await qrOf(c.api, 'site', e.student.id);
    setLimaTime(c.app, day.date, '16:05');
    const early = await scan(c.api, 'site', qr);
    expect([early.status, early.body.code]).toEqual([409, 'NO_CLASS_NOW']);
    expect(early.body.todaySlots.map((s: { groupId: string }) => s.groupId)).toEqual([second.id]);
    setLimaTime(c.app, day.date, '18:02');
    const ok = await scan(c.api, 'site', qr);
    expect([ok.status, ok.body.result, ok.body.attendance.group.id]).toEqual([
      200,
      'RECORDED',
      second.id,
    ]);
  });

  it('manual record on the day the enrollment ended: only for a class that began before', async () => {
    const before = await enrolledStudent(c.api, c.fx, 'site'); // class 16:00–17:30
    const after = await enrolledStudent(c.api, c.fx, 'site');
    const end = (id: string, time: string) =>
      c.fx.db.$executeRaw`UPDATE enrollments SET status = 'ENDED', end_date = ${day.date}::date,
        ended_at = ${lima(day.date, time)}::timestamptz WHERE id = ${id}::uuid`;
    await end(before.enrollmentId, '15:00'); // ended before the class
    await end(after.enrollmentId, '17:00'); // attended, then the family withdrew
    setLimaTime(c.app, day.date, '19:00');
    const refused = await manual(before.student.id, before.group.id);
    expect([refused.status, refused.body.code]).toEqual([409, 'NOT_ENROLLED']);
    const allowed = await manual(after.student.id, after.group.id);
    expect(allowed.status, JSON.stringify(allowed.body)).toBe(201);
  });

  it('a makeup credit is not enough: the student must still be enrolled at the site', async () => {
    const e = await enrolledStudent(c.api, c.fx, 'site');
    const cancel = await c.api
      .call('site', 'post', '/class-cancellations')
      .send({ groupId: e.group.id, sessionDate: day.date, reason: 'Lluvia intensa' });
    expect(cancel.status, JSON.stringify(cancel.body)).toBe(201);
    const credit = await c.fx.db.makeupCredit.findFirstOrThrow({
      where: { studentId: e.student.id },
    });
    const other = await createGroup(c.api, 'site', undefined);
    await c.api.call('site', 'post', `/enrollments/${e.enrollmentId}/end`).send({});
    setLimaTime(c.app, day.date, '16:05');
    const res = await manual(e.student.id, other.id, { makeupCreditId: credit.id });
    expect([res.status, res.body.code]).toEqual([409, 'STUDENT_NOT_ENROLLED']);
    expect(await attendances(e.student.id)).toBe(0);
    const still = await c.fx.db.makeupCredit.findUniqueOrThrow({ where: { id: credit.id } });
    expect(still.usedAt).toBeNull();
  });
});
