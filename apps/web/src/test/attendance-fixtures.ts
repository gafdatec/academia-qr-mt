import {
  type AttendanceDto,
  type AttendanceScanResultDto,
  type AttendanceSessionDto,
  bytesToBase64Url,
  formatQrPayload,
  type QrPublicKeyDto,
  qrSigningMessage,
} from '@alq/shared';
import { GROUP_ID, SLOT_MON } from './catalog-fixtures';
import { SITE_A_ID, STUDENT_ID } from './fixtures';

/** Attendance answers shaped like the B8 API. */
export const ATTENDANCE_ID = '0190a000-0000-7000-8000-0000000000a9';
export const CREDIT_ID = '0190a000-0000-7000-8000-0000000000c9';

const STUDENT = { id: STUDENT_ID, firstName: 'Mateo', lastName: 'Quispe Huamán' };

export function attendance(over: Partial<AttendanceDto> = {}): AttendanceDto {
  return {
    id: ATTENDANCE_ID,
    student: STUDENT,
    site: { id: SITE_A_ID, code: 'LIM-01', name: 'Lima Centro' },
    group: { id: GROUP_ID, name: 'Sub-12 tarde', category: 'Sub-12' },
    schedule: {
      id: SLOT_MON,
      weekday: 'MONDAY',
      startTime: '16:00',
      endTime: '17:30',
      location: null,
    },
    sessionDate: '2026-11-09',
    checkedInAt: '2026-11-09T21:05:00.000Z', // 16:05 Lima
    status: 'PRESENT',
    method: 'QR',
    hadOverdueDebt: false,
    capturedOffline: false,
    notes: null,
    recordedBy: { id: '0190a000-0000-7000-8000-000000000001', firstName: 'Ana', lastName: 'Pérez' },
    createdAt: '2026-11-09T21:05:00.000Z',
    updatedAt: '2026-11-09T21:05:00.000Z',
    ...over,
  };
}

export function scanResult(over: Partial<AttendanceScanResultDto> = {}): AttendanceScanResultDto {
  return {
    result: 'RECORDED',
    attendance: attendance(),
    student: { ...STUDENT, photoUrl: null },
    debt: { hasOverdue: false, overdueCharges: 0, overdueAmount: '0.00' },
    ...over,
  };
}

export function session(over: Partial<AttendanceSessionDto> = {}): AttendanceSessionDto {
  return {
    group: { id: GROUP_ID, name: 'Sub-12 tarde', category: 'Sub-12' },
    date: '2026-11-09',
    weekday: 'MONDAY',
    schedules: [
      { id: SLOT_MON, weekday: 'MONDAY', startTime: '16:00', endTime: '17:30', location: null },
    ],
    students: [
      {
        student: STUDENT,
        enrollmentStatus: 'ACTIVE',
        onLeave: false,
        attendance: {
          id: ATTENDANCE_ID,
          status: 'PRESENT',
          method: 'QR',
          checkedInAt: '2026-11-09T21:05:00.000Z',
        },
      },
      {
        student: {
          id: '0190a000-0000-7000-8000-0000000000e2',
          firstName: 'Lucía',
          lastName: 'Rojas',
        },
        enrollmentStatus: 'ACTIVE',
        onLeave: false,
        attendance: null,
      },
    ],
    summary: { PRESENT: 1, LATE: 0, EXCUSED: 0, ABSENT: 0, PENDING: 1 },
    ...over,
  };
}

/** A real Ed25519 key pair (WebCrypto) that signs QR payloads like the API. */
export async function qrKit() {
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const publicKey: QrPublicKeyDto = {
    algorithm: 'Ed25519',
    publicKey: bytesToBase64Url(raw),
    keyId: 'test-key',
  };
  const sign = async (studentId = STUDENT_ID, version = 1, academyId: string | null = null) => {
    const message = qrSigningMessage(studentId, version, academyId);
    const signature = new Uint8Array(
      await crypto.subtle.sign(
        { name: 'Ed25519' },
        pair.privateKey,
        new TextEncoder().encode(message),
      ),
    );
    return formatQrPayload(studentId, version, bytesToBase64Url(signature), academyId);
  };
  return { publicKey, sign };
}
