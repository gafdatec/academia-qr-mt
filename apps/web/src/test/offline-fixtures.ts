import type {
  OfflineCommandResultDto,
  OfflineRosterDto,
  QrPublicKeyDto,
  RosterStudentDto,
} from '@alq/shared';
import { GROUP_ID, SLOT_MON } from './catalog-fixtures';
import { SITE_A_ID, STUDENT_ID } from './fixtures';

/** Monday 2026-11-09 16:05 Lima (21:05 UTC): inside the 16:00–17:30 class, before tolerance. */
export const MONDAY_1605 = new Date('2026-11-09T21:05:00.000Z');
export const STUDENT_2_ID = '0190a000-0000-7000-8000-0000000000e2';

export function rosterStudent(over: Partial<RosterStudentDto> = {}): RosterStudentDto {
  return {
    id: STUDENT_ID,
    firstName: 'Mateo',
    lastName: 'Quispe Huamán',
    documentNumber: '71234567',
    status: 'ACTIVE',
    qrVersion: 1,
    qrRotatedAt: null,
    hasPhoto: false,
    enrollments: [{ groupId: GROUP_ID, status: 'ACTIVE', startDate: '2026-03-01', leaves: [] }],
    ...over,
  };
}

export function rosterDto(
  over: Partial<OfflineRosterDto> = {},
  qrKey: QrPublicKeyDto = { algorithm: 'Ed25519', publicKey: 'k', keyId: 'test-key' },
): OfflineRosterDto {
  const students = over.students ?? [
    rosterStudent(),
    rosterStudent({
      id: STUDENT_2_ID,
      firstName: 'Lucía',
      lastName: 'Rojas',
      documentNumber: '72345678',
    }),
  ];
  return {
    site: {
      id: SITE_A_ID,
      code: 'LIM-01',
      name: 'Lima Centro',
      checkInOpensMinutesBefore: 30,
      lateToleranceMinutes: 10,
      paymentGraceDays: 3,
    },
    serverTime: MONDAY_1605.toISOString(),
    cursor: MONDAY_1605.toISOString(),
    full: true,
    studentIds: students.map((s) => s.id),
    groups: [
      {
        id: GROUP_ID,
        name: 'Sub-12 tarde',
        category: 'Sub-12',
        schedules: [
          { id: SLOT_MON, weekday: 'MONDAY', startTime: '16:00', endTime: '17:30', location: null },
        ],
      },
    ],
    debts: [],
    qrKey,
    ...over,
    students,
  };
}

export function syncResult(
  over: Partial<OfflineCommandResultDto> & Pick<OfflineCommandResultDto, 'index' | 'clientRef'>,
): OfflineCommandResultDto {
  return {
    type: 'ATTENDANCE_SCAN',
    outcome: 'applied',
    code: null,
    detail: null,
    capturedAt: MONDAY_1605.toISOString(),
    attendance: null,
    payment: null,
    student: null,
    ...over,
  };
}
