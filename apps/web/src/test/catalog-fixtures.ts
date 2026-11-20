import type { EnrollmentDto, FeePlanDto, GroupDto, GroupScheduleDto } from '@alq/shared';
import { SITE_A_ID, STUDENT_ID } from './fixtures';

/** Groups, fee plans and enrollments shaped like the B7/B10 API answers. */
export const GROUP_ID = '0190a000-0000-7000-8000-0000000000b1';
export const GROUP_2_ID = '0190a000-0000-7000-8000-0000000000b2';
export const PLAN_ID = '0190a000-0000-7000-8000-0000000000c1';
export const ENROLLMENT_ID = '0190a000-0000-7000-8000-0000000000d1';
export const SLOT_MON = '0190a000-0000-7000-8000-0000000000a1';
export const SLOT_WED = '0190a000-0000-7000-8000-0000000000a2';

const SITE = { id: SITE_A_ID, code: 'LIM-01', name: 'Lima Centro' };

export function slot(over: Partial<GroupScheduleDto> = {}): GroupScheduleDto {
  return {
    id: SLOT_MON,
    weekday: 'MONDAY',
    startTime: '16:00',
    endTime: '17:30',
    location: null,
    ...over,
  };
}

export function group(over: Partial<GroupDto> = {}): GroupDto {
  return {
    id: GROUP_ID,
    site: SITE,
    name: 'Sub-12 tarde',
    category: 'Sub-12',
    minBirthYear: 2014,
    maxBirthYear: 2015,
    coachName: 'Carlos Rojas',
    capacity: 20,
    status: 'ACTIVE',
    openEnrollments: 1,
    schedules: [slot(), slot({ id: SLOT_WED, weekday: 'WEDNESDAY' })],
    createdAt: '2026-11-01T15:00:00.000Z',
    updatedAt: '2026-11-01T15:00:00.000Z',
    deletedAt: null,
    ...over,
  };
}

export function feePlan(over: Partial<FeePlanDto> = {}): FeePlanDto {
  return {
    id: PLAN_ID,
    site: SITE,
    name: 'Mensualidad',
    amount: '120.00',
    currency: 'PEN',
    billingMode: 'ENROLLMENT_CYCLE',
    description: null,
    dueDay: null,
    cycleDays: null,
    sessionsPerCycle: null,
    isActive: true,
    openEnrollments: 1,
    createdAt: '2026-11-01T15:00:00.000Z',
    updatedAt: '2026-11-01T15:00:00.000Z',
    ...over,
  };
}

export function enrollment(over: Partial<EnrollmentDto> = {}): EnrollmentDto {
  return {
    id: ENROLLMENT_ID,
    site: SITE,
    student: {
      id: STUDENT_ID,
      firstName: 'Mateo',
      lastName: 'Quispe Huamán',
      birthDate: '2015-03-07',
    },
    group: { id: GROUP_ID, name: 'Sub-12 tarde', category: 'Sub-12', status: 'ACTIVE' },
    feePlan: {
      id: PLAN_ID,
      name: 'Mensualidad',
      amount: '120.00',
      currency: 'PEN',
      billingMode: 'ENROLLMENT_CYCLE',
    },
    discountAmount: '0.00',
    discountPercent: 0,
    discountReason: null,
    startDate: '2026-03-15',
    endDate: null,
    status: 'ACTIVE',
    billingAnchorDate: '2026-03-15',
    nextPeriodStart: '2026-12-15',
    leave: null,
    outOfCategory: false,
    createdAt: '2026-11-01T15:00:00.000Z',
    updatedAt: '2026-11-01T15:00:00.000Z',
    ...over,
  };
}
