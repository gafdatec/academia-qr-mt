import {
  type AttendancePersonRef,
  type AttendanceStatusName,
  limaClock,
  type ParsedQr,
} from '@alq/shared';
import { uuidv7 } from '@/lib/attendance/client-ref';
import { evaluateScan, type LocalScanVerdict } from './evaluate';
import { enqueue, listCommands } from './queue';
import { loadRoster } from './roster';

/** Verdict of an offline reading + whether it is safely stored in the queue. */
export type OfflineScanResult = LocalScanVerdict & { stored: boolean };

/**
 * A QR reading that could not reach the API (no connection or server trouble). Keeps the SAME
 * `clientRef` as the online attempt: if that attempt did land, the server answers `duplicate`.
 */
export async function captureScanOffline(input: {
  userId: string;
  siteId: string;
  qrText: string;
  qr: ParsedQr;
  clientRef: string;
  capturedAt: Date;
}): Promise<OfflineScanResult> {
  const [roster, commands] = await Promise.all([
    loadRoster(input.userId, input.siteId),
    listCommands(input.userId),
  ]);
  const verdict = evaluateScan(
    roster,
    input.qr,
    commands.filter((c) => c.siteId === input.siteId),
    input.capturedAt,
  );
  if (verdict.kind !== 'queue') return { ...verdict, stored: false };
  const stored = await enqueue({
    clientRef: input.clientRef,
    userId: input.userId,
    siteId: input.siteId,
    type: 'ATTENDANCE_SCAN',
    payload: { qr: input.qrText },
    capturedAt: input.capturedAt.toISOString(),
    local: {
      studentId: input.qr.studentId,
      student: verdict.student,
      groupId: verdict.group?.id ?? null,
      groupName: verdict.group?.name ?? null,
      sessionDate: limaClock(input.capturedAt).date,
      status: verdict.status,
    },
  });
  return { ...verdict, stored };
}

/**
 * Manual record without a connection (B9 `ATTENDANCE_MANUAL`): today's class of a group the
 * student is enrolled in (the session date is the Lima date of the capture). No makeup credits
 * offline: the copy does not carry them.
 */
export async function captureManualOffline(input: {
  userId: string;
  siteId: string;
  student: AttendancePersonRef;
  group: { id: string; name: string };
  status: AttendanceStatusName;
  notes: string;
  capturedAt?: Date;
  clientRef?: string;
}): Promise<boolean> {
  const capturedAt = input.capturedAt ?? new Date();
  return enqueue({
    clientRef: input.clientRef ?? uuidv7(capturedAt.getTime()),
    userId: input.userId,
    siteId: input.siteId,
    type: 'ATTENDANCE_MANUAL',
    payload: {
      studentId: input.student.id,
      groupId: input.group.id,
      status: input.status,
      notes: input.notes,
    },
    capturedAt: capturedAt.toISOString(),
    local: {
      studentId: input.student.id,
      student: input.student,
      groupId: input.group.id,
      groupName: input.group.name,
      sessionDate: limaClock(capturedAt).date,
      status: input.status,
    },
  });
}
