import { randomBytes } from 'node:crypto';
import { addDaysIso, limaInstant, limaToday, type WeekdayName, weekdayOf } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { expect, vi } from 'vitest';
import { Clock } from '../../src/infra/clock/clock.js';
import { createGroup, enroll, type GroupBody } from './catalog.js';
import type { Fixtures } from './fixtures.js';
import { type Api, type StudentBody, studentPayload } from './people.js';

/** UUID v7 (48-bit ms timestamp + random), like the web's command queue. */
export function uuidv7(): string {
  const b = randomBytes(16);
  const ms = BigInt(Date.now());
  for (let i = 0; i < 6; i++) b[i] = Number((ms >> BigInt(8 * (5 - i))) & 0xffn);
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x70;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * The "class day" of a test file: the next Monday strictly after the real today (Lima), so
 * enrollments created with a start date in the past always cover it, whenever CI runs.
 */
export function classDay(): { date: string; weekday: WeekdayName } {
  let d = addDaysIso(limaToday(), 1);
  while (weekdayOf(d) !== 'MONDAY') d = addDaysIso(d, 1);
  return { date: d, weekday: 'MONDAY' };
}

/** Freezes the API clock at a Lima wall-clock time of `date` (restore with vi.restoreAllMocks). */
export function setLimaTime(app: NestExpressApplication, date: string, time: string): void {
  vi.spyOn(app.get(Clock), 'now').mockReturnValue(limaInstant(date, time));
}

/** Enrollment start date that is valid today and covers the class day. */
export const PAST_START = () => addDaysIso(limaToday(), -30);

export interface Enrolled {
  student: StudentBody;
  group: GroupBody;
  enrollmentId: string;
  guardianId: string;
}

/** Student (new guardian) enrolled since PAST_START in a new group with one Monday slot. */
export async function enrolledStudent(
  api: Api,
  fx: Fixtures,
  who: string,
  slot = { startTime: '16:00', endTime: '17:30' },
  group?: GroupBody,
): Promise<Enrolled> {
  const g =
    group ??
    (await createGroup(api, who, undefined, {
      schedules: [{ weekday: 'MONDAY', ...slot, location: 'Cancha 1' }],
    }));
  const student = await api.createStudent(who, studentPayload(fx.tag));
  const e = await enroll(api, who, undefined, {
    studentId: student.id,
    groupId: g.id,
    startDate: PAST_START(),
  });
  const guardianId = student.guardians[0]?.guardianId ?? '';
  expect(guardianId).not.toBe('');
  return { student, group: g, enrollmentId: e.id, guardianId };
}

export async function qrOf(api: Api, who: string, studentId: string): Promise<string> {
  const res = await api.call(who, 'get', `/students/${studentId}/qr`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.payload as string;
}

export function scan(api: Api, who: string, qr: string, extra: Record<string, unknown> = {}) {
  return api.call(who, 'post', '/attendance/scan').send({ qr, clientRef: uuidv7(), ...extra });
}
