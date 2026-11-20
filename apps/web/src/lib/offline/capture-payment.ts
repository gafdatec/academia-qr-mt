import { type AttendancePersonRef, limaClock, type PaymentMethodName } from '@alq/shared';
import { uuidv7 } from '@/lib/attendance/client-ref';
import { type DeviceRecord, offlineDb } from './db';
import { localDevice } from './device';
import { enqueue } from './queue';

/** "P-7F3A-0004": device tag (last 4 hex of its id) + per-device counter (B10 regex). */
export function provisionalNumber(deviceId: string, seq: number): string {
  const tag = deviceId.replace(/-/g, '').slice(-4).toUpperCase();
  return `P-${tag}-${String(seq).padStart(4, '0')}`;
}

/** Next provisional number of this browser for the user (atomic in IndexedDB). */
async function nextProvisional(userId: string): Promise<string | null> {
  const db = offlineDb();
  const device = await localDevice(userId);
  if (!db || !device || device.revokedAt) return null;
  try {
    return await db.transaction('rw', db.devices, async () => {
      const row: DeviceRecord = (await db.devices.get(userId)) ?? device;
      const seq = (row.paymentSeq ?? 0) + 1;
      await db.devices.put({ ...row, paymentSeq: seq });
      return provisionalNumber(row.deviceId, seq);
    });
  } catch {
    return null;
  }
}

export interface OfflinePaymentInput {
  userId: string;
  siteId: string;
  student: AttendancePersonRef;
  amount: string;
  method: PaymentMethodName;
  operationNumber: string | null;
  notes: string | null;
  /** The online attempt's clientRef when the request failed on the way (same payment). */
  clientRef?: string;
  capturedAt?: Date;
}

export type OfflinePaymentResult =
  | { kind: 'stored'; provisionalNumber: string; clientRef: string; capturedAt: string }
  /** This browser was blocked for the user: payments could never be sent. */
  | { kind: 'revoked' }
  /** IndexedDB missing (private mode, no space). */
  | { kind: 'unavailable' };

/**
 * Payment taken without a connection (B10 `PAYMENT` command): only amount, method and
 * operation number; the server assigns the money to the oldest charges (or credit) and the
 * definitive receipt number when the queue is sent. Keeps the online clientRef if there was one:
 * if that attempt did land, the server answers `duplicate`.
 */
export async function capturePaymentOffline(
  input: OfflinePaymentInput,
): Promise<OfflinePaymentResult> {
  const device = await localDevice(input.userId);
  if (device?.revokedAt) return { kind: 'revoked' };
  const number = await nextProvisional(input.userId);
  if (!number) return { kind: 'unavailable' };
  const at = input.capturedAt ?? new Date();
  const clientRef = input.clientRef ?? uuidv7(at.getTime());
  const capturedAt = at.toISOString();
  const stored = await enqueue({
    clientRef,
    userId: input.userId,
    siteId: input.siteId,
    type: 'PAYMENT',
    payload: {
      studentId: input.student.id,
      amount: input.amount,
      method: input.method,
      operationNumber: input.operationNumber,
      notes: input.notes,
      provisionalNumber: number,
    },
    capturedAt,
    local: {
      studentId: input.student.id,
      student: input.student,
      groupId: null,
      groupName: null,
      sessionDate: limaClock(at).date,
      status: null,
      payment: { amount: input.amount, method: input.method, provisionalNumber: number },
    },
  });
  return stored
    ? { kind: 'stored', provisionalNumber: number, clientRef, capturedAt }
    : { kind: 'unavailable' };
}
