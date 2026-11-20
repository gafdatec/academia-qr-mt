import type { Prisma } from '@alq/database';
import type { GroupDto, GroupScheduleDto } from '@alq/shared';
import type { Tx } from '../people/people.db.js';
import { iso } from '../people/people.mapper.js';
import { fromDbTime, OPEN_STATUSES } from './catalog.db.js';

export const SCHEDULE_SELECT = {
  id: true,
  weekday: true,
  startTime: true,
  endTime: true,
  location: true,
} satisfies Prisma.GroupScheduleSelect;

type ScheduleRow = Prisma.GroupScheduleGetPayload<{ select: typeof SCHEDULE_SELECT }>;

/** Weekday follows the enum (Monday first), then start time. */
export const SCHEDULE_ORDER: Prisma.GroupScheduleOrderByWithRelationInput[] = [
  { weekday: 'asc' },
  { startTime: 'asc' },
];

export const GROUP_SELECT = {
  id: true,
  site: { select: { id: true, code: true, name: true } },
  name: true,
  category: true,
  minBirthYear: true,
  maxBirthYear: true,
  coachName: true,
  capacity: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  schedules: { orderBy: SCHEDULE_ORDER, select: SCHEDULE_SELECT },
  _count: { select: { enrollments: { where: { status: OPEN_STATUSES } } } },
} satisfies Prisma.GroupSelect;

export type GroupRow = Prisma.GroupGetPayload<{ select: typeof GROUP_SELECT }>;

export function toScheduleDto(row: ScheduleRow): GroupScheduleDto {
  return {
    id: row.id,
    weekday: row.weekday,
    startTime: fromDbTime(row.startTime),
    endTime: fromDbTime(row.endTime),
    location: row.location,
  };
}

export function toGroupDto(row: GroupRow): GroupDto {
  return {
    id: row.id,
    site: row.site,
    name: row.name,
    category: row.category,
    minBirthYear: row.minBirthYear,
    maxBirthYear: row.maxBirthYear,
    coachName: row.coachName,
    capacity: row.capacity,
    status: row.status,
    openEnrollments: row._count.enrollments,
    schedules: row.schedules.map(toScheduleDto),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deletedAt: iso(row.deletedAt),
  };
}

/** Audited fields of a group (no personal data). */
export function groupSnapshot(row: GroupRow): Record<string, unknown> {
  return {
    name: row.name,
    category: row.category,
    minBirthYear: row.minBirthYear,
    maxBirthYear: row.maxBirthYear,
    coachName: row.coachName,
    capacity: row.capacity,
    status: row.status,
  };
}

export function scheduleSnapshot(s: GroupScheduleDto): Record<string, unknown> {
  return { weekday: s.weekday, startTime: s.startTime, endTime: s.endTime, location: s.location };
}

export function readGroup(tx: Tx, id: string): Promise<GroupRow> {
  return tx.group.findUniqueOrThrow({ where: { id }, select: GROUP_SELECT });
}
