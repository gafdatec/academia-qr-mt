import { limaInstant } from '@alq/shared';
import { expect } from 'vitest';
import { uuidv7 } from './attendance.js';
import type { Api } from './people.js';

/** Registers a device of `who` (on their only site) and returns its id. */
export async function device(api: Api, who: string, site?: string): Promise<string> {
  const id = uuidv7();
  const res = await api.call(who, 'post', '/devices', site).send({ id, label: `Celular ${who}` });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return id;
}

/** ISO instant of a Lima wall-clock time, shifted by `shiftMs` (phone clock error). */
export const lima = (date: string, time: string, shiftMs = 0) =>
  new Date(limaInstant(date, time).getTime() + shiftMs).toISOString();

export function scanCmd(qr: string, capturedAt: string, clientRef = uuidv7()) {
  return { clientRef, type: 'ATTENDANCE_SCAN', capturedAt, payload: { qr } };
}

export function manualCmd(
  payload: { studentId: string; groupId: string; status?: string; notes?: string },
  capturedAt: string,
  clientRef = uuidv7(),
) {
  return {
    clientRef,
    type: 'ATTENDANCE_MANUAL',
    capturedAt,
    payload: { status: 'PRESENT', notes: 'Registro sin conexión', ...payload },
  };
}

export function sync(
  api: Api,
  who: string,
  deviceId: string,
  deviceNow: string,
  commands: unknown[],
  site?: string,
) {
  return api.call(who, 'post', '/offline/sync', site).send({ deviceId, deviceNow, commands });
}
