import { z } from 'zod';
import { PageQuerySchema } from './auth.js';
import type { StudentSiteRef } from './students.js';
import { BooleanQuerySchema, cleanText } from './text.js';

/** Mirrors the Prisma `GroupStatus` enum. */
export const GROUP_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export type GroupStatusName = (typeof GROUP_STATUSES)[number];

/** Mirrors the Prisma `Weekday` enum (ISO order, Monday first). */
export const WEEKDAYS = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
] as const;
export type WeekdayName = (typeof WEEKDAYS)[number];

/** Weekly slots per group (e.g. 3 days × 2 turns leaves room to spare). */
export const MAX_SCHEDULES_PER_GROUP = 14;
export const MIN_SESSION_MINUTES = 15;
export const MAX_SESSION_MINUTES = 360;
export const MAX_GROUP_CAPACITY = 500;
export const MIN_BIRTH_YEAR = 1950;
export const MAX_BIRTH_YEAR = 2100;

/** Wall-clock time in America/Lima, `HH:MM` 24 h (stored as `time(0)`). */
export const TimeOfDaySchema = z
  .string()
  .trim()
  .regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, { message: 'must be a time HH:MM (24 h)' });

export function minutesOfDay(time: string): number {
  const [h = '0', m = '0'] = time.split(':');
  return Number(h) * 60 + Number(m);
}

interface Slot {
  weekday: WeekdayName;
  startTime: string;
  endTime: string;
}

/** Two slots of the same weekday overlap (touching ends, 16:00–17:00 and 17:00–18:00, do not). */
export function slotsOverlap(a: Slot, b: Slot): boolean {
  return a.weekday === b.weekday && a.startTime < b.endTime && b.startTime < a.endTime;
}

/** Index pairs of overlapping slots in a list (empty when the list is consistent). */
export function findOverlaps(slots: readonly Slot[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i];
      const b = slots[j];
      if (a && b && slotsOverlap(a, b)) out.push([i, j]);
    }
  }
  return out;
}

function durationOk(v: { startTime?: string; endTime?: string }): boolean {
  if (!v.startTime || !v.endTime) return true;
  const minutes = minutesOfDay(v.endTime) - minutesOfDay(v.startTime);
  return minutes >= MIN_SESSION_MINUTES && minutes <= MAX_SESSION_MINUTES;
}
const DURATION = {
  message: `must end ${MIN_SESSION_MINUTES}-${MAX_SESSION_MINUTES} minutes after startTime`,
  path: ['endTime'],
};

const scheduleFields = {
  weekday: z.enum(WEEKDAYS),
  startTime: TimeOfDaySchema,
  endTime: TimeOfDaySchema,
  location: cleanText(1, 80).nullable(),
};

export const GroupScheduleCreateSchema = z
  .object({ ...scheduleFields, location: scheduleFields.location.optional() })
  .strict()
  .refine(durationOk, DURATION);
export type GroupScheduleCreateInput = z.input<typeof GroupScheduleCreateSchema>;
export type GroupScheduleCreateData = z.output<typeof GroupScheduleCreateSchema>;

/** Partial change; the API re-checks duration and overlaps against the merged slot. */
export const GroupScheduleUpdateSchema = z
  .object(scheduleFields)
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing to update' })
  .refine(durationOk, DURATION);
export type GroupScheduleUpdateData = z.output<typeof GroupScheduleUpdateSchema>;

/** True when the slot (start/end) lasts an allowed number of minutes. */
export function scheduleDurationOk(startTime: string, endTime: string): boolean {
  return durationOk({ startTime, endTime });
}

const BirthYearSchema = z.int().min(MIN_BIRTH_YEAR).max(MAX_BIRTH_YEAR);

const groupFields = {
  name: cleanText(2, 80),
  category: cleanText(1, 40).nullable(),
  minBirthYear: BirthYearSchema.nullable(),
  maxBirthYear: BirthYearSchema.nullable(),
  coachName: cleanText(2, 120).nullable(),
  capacity: z.int().min(1).max(MAX_GROUP_CAPACITY).nullable(),
};

const BIRTH_YEARS = { message: 'must not be after maxBirthYear', path: ['minBirthYear'] };
const birthYearsOk = (v: { minBirthYear?: number | null; maxBirthYear?: number | null }) =>
  v.minBirthYear == null || v.maxBirthYear == null || v.minBirthYear <= v.maxBirthYear;

/**
 * New group (category/team) of a site with its weekly schedule. `siteId` defaults to the active
 * site (x-site-id). Birth years define the category (e.g. Sub-10 = 2016–2017).
 */
export const GroupCreateSchema = z
  .object({
    siteId: z.uuid().optional(),
    name: groupFields.name,
    category: groupFields.category.optional(),
    minBirthYear: groupFields.minBirthYear.optional(),
    maxBirthYear: groupFields.maxBirthYear.optional(),
    coachName: groupFields.coachName.optional(),
    capacity: groupFields.capacity.optional(),
    schedules: z.array(GroupScheduleCreateSchema).max(MAX_SCHEDULES_PER_GROUP).default([]),
  })
  .strict()
  .refine(birthYearsOk, BIRTH_YEARS)
  .refine((v) => findOverlaps(v.schedules).length === 0, {
    message: 'must not contain overlapping slots on the same weekday',
    path: ['schedules'],
  });
export type GroupCreateInput = z.input<typeof GroupCreateSchema>;
export type GroupCreateData = z.output<typeof GroupCreateSchema>;

/** Partial update. The site of a group never changes (create a new group instead). */
export const GroupUpdateSchema = z
  .object({ ...groupFields, status: z.enum(GROUP_STATUSES) })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing to update' })
  .refine(birthYearsOk, BIRTH_YEARS);
export type GroupUpdateInput = z.input<typeof GroupUpdateSchema>;
export type GroupUpdateData = z.output<typeof GroupUpdateSchema>;

export const GroupListQuerySchema = PageQuerySchema.extend({
  q: z.string().trim().min(1).max(80).optional(),
  status: z.enum(GROUP_STATUSES).optional(),
  weekday: z.enum(WEEKDAYS).optional(),
  /** B13: `missing` = groups without a coach (families see the coach in the schedule). */
  coach: z.enum(['missing']).optional(),
  /** Honoured for SYSTEM_ADMIN only. */
  includeDeleted: BooleanQuerySchema,
});
export type GroupListQuery = z.output<typeof GroupListQuerySchema>;

export interface GroupScheduleDto {
  id: string;
  weekday: WeekdayName;
  startTime: string;
  endTime: string;
  location: string | null;
}

export interface GroupDto {
  id: string;
  site: StudentSiteRef;
  name: string;
  category: string | null;
  minBirthYear: number | null;
  maxBirthYear: number | null;
  coachName: string | null;
  capacity: number | null;
  status: GroupStatusName;
  /** ACTIVE + PAUSED enrollments (a paused student keeps their place). */
  openEnrollments: number;
  schedules: GroupScheduleDto[];
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}
