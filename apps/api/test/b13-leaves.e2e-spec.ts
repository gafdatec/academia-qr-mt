import { addDaysIso, addMonthsClamped, limaToday } from '@alq/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  classDay,
  enrolledStudent,
  qrOf,
  scan,
  setLimaTime,
  uuidv7,
} from './support/attendance.js';
import { type B13Context, b13Setup, b13Teardown } from './support/b13.js';
import { createGroup, createPlan, enroll } from './support/catalog.js';
import { login } from './support/fixtures.js';
import { familyLogin, studentPayload } from './support/people.js';

interface Fee {
  id: string;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  description: string;
}

describe('B13 · leaves (descanso): no class on those days and the cycle moves (e2e)', () => {
  let c: B13Context;
  let planId: string;
  let groupId: string;
  const today = limaToday();
  const day = classDay();
  const nextMonth = addMonthsClamped(today, 1);

  beforeAll(async () => {
    c = await b13Setup();
    planId = (await createPlan(c.api, 'site', undefined, { amount: '170.00' })).id;
    groupId = (await createGroup(c.api, 'site', undefined, { capacity: 50 })).id;
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => b13Teardown(c));

  async function billed() {
    const student = await c.api.createStudent('site', studentPayload(c.fx.tag));
    const e = await enroll(c.api, 'site', undefined, {
      studentId: student.id,
      groupId,
      feePlanId: planId,
      startDate: today,
    });
    return { student, enrollmentId: e.id };
  }
  const fees = async (studentId: string): Promise<Fee[]> =>
    (
      (await c.api.call('site', 'get', `/charges?studentId=${studentId}&pageSize=50`)).body
        .items as Fee[]
    ).sort((a, b) => a.periodStart.localeCompare(b.periodStart));
  const leave = (who: string, enrollmentId: string, from: number, to: number) =>
    c.api.call(who, 'post', `/enrollments/${enrollmentId}/leaves`).send({
      startDate: addDaysIso(today, from),
      endDate: addDaysIso(today, to),
      reason: 'Lesión en el tobillo',
    });
  const enrollment = async (id: string) =>
    (await c.api.call('site', 'get', `/enrollments/${id}`)).body;

  it('7 days of rest: the paid period ends 7 days later and the next due date moves 7 days', async () => {
    const { student, enrollmentId } = await billed();
    const [first] = await fees(student.id);
    expect(first?.periodEnd).toBe(addDaysIso(nextMonth, -1));

    const res = await leave('site', enrollmentId, 2, 8);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.leave).toMatchObject({ days: 7, shiftDays: 7, state: 'SCHEDULED' });
    expect([res.body.shiftedCharges, res.body.nextPeriodStart]).toEqual([
      1,
      addDaysIso(nextMonth, 7),
    ]);
    const [moved] = await fees(student.id);
    expect([moved?.periodStart, moved?.periodEnd, moved?.dueDate]).toEqual([
      today,
      addDaysIso(nextMonth, 6),
      today,
    ]);
    expect(moved?.description).toContain(addDaysIso(nextMonth, 6).split('-').reverse().join('/'));
    const e = await enrollment(enrollmentId);
    expect([e.nextPeriodStart, e.leave?.endDate]).toEqual([
      addDaysIso(nextMonth, 7),
      addDaysIso(today, 8),
    ]);

    // The student comes back after 3 days: 4 days go back to the cycle.
    const early = await c.api
      .call('site', 'post', `/leaves/${res.body.leave.id}/end-early`)
      .send({ lastDay: addDaysIso(today, 4) });
    expect(early.status, JSON.stringify(early.body)).toBe(200);
    expect(early.body.leave).toMatchObject({ days: 3, shiftDays: 3 });
    expect(early.body.nextPeriodStart).toBe(addDaysIso(nextMonth, 3));
    expect((await fees(student.id))[0]?.periodEnd).toBe(addDaysIso(nextMonth, 2));

    // Registered by mistake: cancelling puts every date back.
    const cancelled = await c.api
      .call('site', 'post', `/leaves/${res.body.leave.id}/cancel`)
      .send({ reason: 'Era otro alumno' });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    expect(cancelled.body.leave).toMatchObject({ state: 'CANCELLED', shiftDays: 0 });
    expect(cancelled.body.nextPeriodStart).toBe(nextMonth);
    expect((await fees(student.id))[0]?.periodEnd).toBe(addDaysIso(nextMonth, -1));
    expect((await enrollment(enrollmentId)).leave).toBeNull();
    const twice = await c.api
      .call('site', 'post', `/leaves/${res.body.leave.id}/cancel`)
      .send({ reason: 'Otra vez' });
    expect([twice.status, twice.body.code]).toEqual([409, 'LEAVE_NOT_OPEN']);
  });

  it('charges paid in advance move with the cycle (period, due date and plan parts)', async () => {
    const { student, enrollmentId } = await billed();
    const paid = await c.api.call('site', 'post', '/payments').send({
      studentId: student.id,
      amount: '170.00',
      method: 'YAPE',
      enrollmentId,
      advancePeriods: 1,
      clientRef: uuidv7(),
    });
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    const before = await fees(student.id);
    expect(before.map((f) => f.periodStart)).toEqual([today, nextMonth]);
    const second = before[1]?.id ?? '';
    const plan = await c.api.call('site', 'put', `/charges/${second}/installments`).send({
      parts: [
        { amount: '85.00', dueDate: nextMonth },
        { amount: '85.00', dueDate: addDaysIso(nextMonth, 15) },
      ],
    });
    expect(plan.status, JSON.stringify(plan.body)).toBe(200);

    const res = await leave('site', enrollmentId, 1, 10);
    expect([res.status, res.body.leave.shiftDays, res.body.shiftedCharges]).toEqual([201, 10, 2]);
    const after = await fees(student.id);
    expect(after.map((f) => [f.periodStart, f.periodEnd, f.dueDate])).toEqual([
      [today, addDaysIso(nextMonth, 9), today],
      [
        addDaysIso(nextMonth, 10),
        addDaysIso(addMonthsClamped(addDaysIso(nextMonth, 10), 1), -1),
        addDaysIso(nextMonth, 10),
      ],
    ]);
    const moved = await c.api.call('site', 'get', `/charges/${second}`);
    expect(moved.body.installments.map((i: { dueDate: string }) => i.dueDate)).toEqual([
      addDaysIso(nextMonth, 10),
      addDaysIso(nextMonth, 25),
    ]);
    // The cron keeps issuing from the new anchor: the third period follows the second.
    expect(res.body.nextPeriodStart).toBe(addMonthsClamped(addDaysIso(nextMonth, 10), 1));
  });

  it('on leave: the QR and the manual record answer STUDENT_ON_LEAVE; the family sees it', async () => {
    const e = await enrolledStudent(c.api, c.fx, 'site');
    const family = await familyLogin(c.fx, c.app, login, 'guardian', e.guardianId, `g-${c.fx.tag}`);
    c.api.sessions.guardian = family.session;
    const res = await c.api.call('site', 'post', `/enrollments/${e.enrollmentId}/leaves`).send({
      startDate: addDaysIso(day.date, -1),
      endDate: addDaysIso(day.date, 2),
      reason: 'Descanso médico',
    });
    // No fee plan: the leave is registered, nothing to move.
    expect([res.status, res.body.leave.shiftDays, res.body.nextPeriodStart]).toEqual([
      201,
      0,
      null,
    ]);
    setLimaTime(c.app, day.date, '16:05');
    const scanned = await scan(c.api, 'site', await qrOf(c.api, 'site', e.student.id));
    expect([scanned.status, scanned.body.code, scanned.body.leaveUntil]).toEqual([
      409,
      'STUDENT_ON_LEAVE',
      addDaysIso(day.date, 2),
    ]);
    const manual = await c.api.call('site', 'post', '/attendance').send({
      studentId: e.student.id,
      groupId: e.group.id,
      status: 'PRESENT',
      notes: 'Vino igual',
      clientRef: uuidv7(),
    });
    expect([manual.status, manual.body.code]).toEqual([409, 'STUDENT_ON_LEAVE']);
    expect(await c.fx.db.attendance.count({ where: { studentId: e.student.id } })).toBe(0);
    const roll = await c.api.call(
      'site',
      'get',
      `/attendance/session?groupId=${e.group.id}&date=${day.date}`,
    );
    expect(roll.body.students[0]).toMatchObject({ onLeave: true, attendance: null });
    expect(roll.body.summary.PENDING).toBe(0);

    vi.restoreAllMocks();
    const schedule = await c.api.call('guardian', 'get', `/students/${e.student.id}/schedule`);
    expect(schedule.body.items[0].leave).toMatchObject({ endDate: addDaysIso(day.date, 2) });
    const seen = await c.api.call('guardian', 'get', `/enrollments/${e.enrollmentId}/leaves`);
    expect([seen.status, seen.body[0].reason]).toEqual([200, null]);
    const notice = await c.fx.db.notification.findFirst({
      where: { userId: family.userId, title: 'Descanso registrado' },
    });
    expect(notice?.body).toContain('no hay clase');
    const write = await c.api
      .call('guardian', 'post', `/enrollments/${e.enrollmentId}/leaves`)
      .send({ startDate: today, endDate: today, reason: 'No permitido' });
    expect(write.status).toBe(403);
  });

  it('rules: overlap, attendance on those days, range, paused or ended enrollment, scope', async () => {
    const { enrollmentId } = await billed();
    expect((await leave('site', enrollmentId, 3, 6)).status).toBe(201);
    const overlap = await leave('site', enrollmentId, 6, 9);
    expect([overlap.status, overlap.body.code]).toEqual([409, 'LEAVE_OVERLAP']);
    expect((await leave('site', enrollmentId, 20, 19)).status).toBe(400);
    expect((await leave('site', enrollmentId, 61, 62)).status).toBe(400);
    expect((await leave('site', enrollmentId, 10, 100)).status).toBe(400);
    expect((await leave('site', enrollmentId, -1, 0)).status).toBe(400); // before the enrollment
    expect((await leave('other', enrollmentId, 10, 11)).status).toBe(404);
    expect((await leave('general', enrollmentId, 10, 11)).body.code).toBe('READ_ONLY_ROLE');

    const attended = await enrolledStudent(c.api, c.fx, 'site');
    setLimaTime(c.app, day.date, '16:05');
    expect((await scan(c.api, 'site', await qrOf(c.api, 'site', attended.student.id))).status).toBe(
      200,
    );
    const clash = await c.api
      .call('site', 'post', `/enrollments/${attended.enrollmentId}/leaves`)
      .send({ startDate: day.date, endDate: addDaysIso(day.date, 3), reason: 'Lesión' });
    expect([clash.status, clash.body.code]).toEqual([409, 'LEAVE_HAS_ATTENDANCE']);
    vi.restoreAllMocks();

    await c.api.call('site', 'patch', `/enrollments/${enrollmentId}`).send({ status: 'PAUSED' });
    const paused = await leave('site', enrollmentId, 12, 13);
    expect([paused.status, paused.body.code]).toEqual([409, 'ENROLLMENT_PAUSED']);
    await c.api.call('site', 'post', `/enrollments/${enrollmentId}/end`).send({});
    const ended = await leave('site', enrollmentId, 12, 13);
    expect([ended.status, ended.body.code]).toEqual([409, 'ENROLLMENT_ENDED']);
    const audits = await c.fx.db.auditLog.count({
      where: { action: 'LEAVE_REGISTERED', actorId: c.userIds.site },
    });
    expect(audits).toBeGreaterThanOrEqual(1);
  });
});
