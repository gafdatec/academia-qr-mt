import type {
  GuardianDto,
  MeResponse,
  SiteDto,
  StudentDto,
  StudentGuardianDto,
  StudentSummaryDto,
  UserDto,
} from '@alq/shared';

export const SITE_A_ID = '0190a000-0000-7000-8000-00000000000a';
export const SITE_B_ID = '0190a000-0000-7000-8000-00000000000b';

export function site(over: Partial<SiteDto> = {}): SiteDto {
  return {
    id: SITE_A_ID,
    code: 'LIM-01',
    name: 'Lima Centro',
    address: 'Av. Giráldez 123',
    reference: null,
    district: 'Lima',
    province: 'Lima',
    department: 'Lima',
    latitude: -12.065,
    longitude: -75.2049,
    mapsUrl: null,
    phone: '964123456',
    email: null,
    status: 'ACTIVE',
    checkInOpensMinutesBefore: 30,
    lateToleranceMinutes: 15,
    paymentGraceDays: 0,
    dueSoonReminderDays: 3,
    makeupCreditDays: 30,
    sendAttendanceEmails: true,
    createdAt: '2026-11-01T15:00:00.000Z',
    updatedAt: '2026-11-01T15:00:00.000Z',
    deletedAt: null,
    ...over,
  };
}

export function user(over: Partial<UserDto> = {}): UserDto {
  return {
    id: '0190a000-0000-7000-8000-0000000000c1',
    username: 'luis@alq.test',
    email: 'luis@alq.test',
    role: 'SITE_ADMIN',
    status: 'ACTIVE',
    firstName: 'Luis',
    lastName: 'Quispe',
    phone: null,
    mustChangePassword: false,
    lockedUntil: null,
    lastLoginAt: null,
    createdAt: '2026-11-01T15:00:00.000Z',
    updatedAt: '2026-11-01T15:00:00.000Z',
    deletedAt: null,
    sites: [{ id: SITE_A_ID, code: 'LIM-01', name: 'Lima Centro' }],
    ...over,
  };
}

export function me(over: Partial<MeResponse> = {}): MeResponse {
  return {
    id: '0190a000-0000-7000-8000-000000000001',
    username: 'admin@alq.test',
    role: 'SYSTEM_ADMIN',
    firstName: 'Ana',
    lastName: 'Pérez',
    email: 'admin@alq.test',
    mustChangePassword: false,
    sites: [{ id: SITE_A_ID, code: 'LIM-01', name: 'Lima Centro' }],
    ...over,
  };
}

export const STUDENT_ID = '0190a000-0000-7000-8000-0000000000e1';
export const GUARDIAN_ID = '0190a000-0000-7000-8000-0000000000f1';
export const GUARDIAN_2_ID = '0190a000-0000-7000-8000-0000000000f2';

export function studentLink(over: Partial<StudentGuardianDto> = {}): StudentGuardianDto {
  return {
    guardianId: GUARDIAN_ID,
    firstName: 'Rosa',
    lastName: 'Huamán',
    relationship: 'MOTHER',
    isPrimary: true,
    receivesNotifications: true,
    phone: '964123456',
    email: 'rosa@mail.test',
    imageConsent: true,
    ...over,
  };
}

export function studentSummary(over: Partial<StudentSummaryDto> = {}): StudentSummaryDto {
  return {
    id: STUDENT_ID,
    site: { id: SITE_A_ID, code: 'LIM-01', name: 'Lima Centro' },
    firstName: 'Mateo',
    lastName: 'Quispe Huamán',
    documentType: 'DNI',
    documentNumber: '71234567',
    birthDate: '2015-03-07',
    enrollmentDate: '2026-02-01',
    status: 'ACTIVE',
    hasPhoto: false,
    hasAccount: false,
    deletedAt: null,
    ...over,
  };
}

export function student(over: Partial<StudentDto> = {}): StudentDto {
  return {
    ...studentSummary(),
    qrVersion: 1,
    notes: null,
    account: null,
    guardians: [studentLink()],
    createdAt: '2026-11-01T15:00:00.000Z',
    updatedAt: '2026-11-01T15:00:00.000Z',
    ...over,
  };
}

export function guardian(over: Partial<GuardianDto> = {}): GuardianDto {
  return {
    id: GUARDIAN_ID,
    firstName: 'Rosa',
    lastName: 'Huamán',
    documentType: 'DNI',
    documentNumber: '40123456',
    phone: '964123456',
    email: 'rosa@mail.test',
    address: null,
    notifyByEmail: true,
    dataConsentAt: '2026-11-01T15:00:00.000Z',
    imageConsentAt: '2026-11-01T15:00:00.000Z',
    account: null,
    hasAccount: false,
    createdAt: '2026-11-01T15:00:00.000Z',
    updatedAt: '2026-11-01T15:00:00.000Z',
    deletedAt: null,
    children: [
      {
        studentId: STUDENT_ID,
        firstName: 'Mateo',
        lastName: 'Quispe Huamán',
        siteId: SITE_A_ID,
        status: 'ACTIVE',
        relationship: 'MOTHER',
        isPrimary: true,
        receivesNotifications: true,
      },
    ],
    ...over,
  };
}
