import {
  type GroupDto,
  type GroupScheduleCreateData,
  type GroupScheduleDto,
  type GroupScheduleUpdateData,
  MAX_SCHEDULES_PER_GROUP,
  scheduleDurationOk,
  slotsOverlap,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { type AuditEntry, AuditService } from '../audit/audit.service.js';
import type { Tx } from '../people/people.db.js';
import { invalidField } from '../students/students.rules.js';
import { lockGroup, toDbTime } from './catalog.db.js';
import {
  readGroup as read,
  SCHEDULE_ORDER,
  SCHEDULE_SELECT,
  scheduleSnapshot,
  toGroupDto,
  toScheduleDto,
} from './groups.mapper.js';

const scheduleNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Schedule not found.' });

/**
 * Weekly slots of a group. Every change locks the group row (FOR UPDATE), so overlap and limit
 * checks cannot race. Removing a slot keeps past attendances (their `group_schedule_id` is set
 * to NULL; group and date stay).
 */
@Injectable()
export class GroupSchedulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async add(
    ctx: AccessContext,
    groupId: string,
    input: GroupScheduleCreateData,
    meta: RequestMeta,
  ): Promise<GroupDto> {
    return this.prisma.client.$transaction(async (tx) => {
      const group = await lockGroup(tx, ctx, groupId);
      const current = await schedulesOf(tx, groupId);
      if (current.length >= MAX_SCHEDULES_PER_GROUP) {
        throw new AppException(HttpStatus.CONFLICT, 'SCHEDULE_LIMIT_REACHED', {
          detail: `A group has at most ${MAX_SCHEDULES_PER_GROUP} weekly slots.`,
        });
      }
      const slot = { ...input, location: input.location ?? null };
      assertNoOverlap(current, slot);
      const created = await tx.groupSchedule.create({
        data: {
          groupId,
          weekday: slot.weekday,
          startTime: toDbTime(slot.startTime),
          endTime: toDbTime(slot.endTime),
          location: slot.location,
        },
        select: { id: true },
      });
      await this.record(tx, ctx, meta, {
        action: 'CREATE',
        entity: 'group_schedule',
        entityId: created.id,
        siteId: group.siteId,
        after: { groupId, ...scheduleSnapshot({ id: created.id, ...slot }) },
      });
      return toGroupDto(await read(tx, groupId));
    });
  }

  async update(
    ctx: AccessContext,
    groupId: string,
    scheduleId: string,
    input: GroupScheduleUpdateData,
    meta: RequestMeta,
  ): Promise<GroupDto> {
    return this.prisma.client.$transaction(async (tx) => {
      const group = await lockGroup(tx, ctx, groupId);
      const current = await schedulesOf(tx, groupId);
      const before = current.find((s) => s.id === scheduleId);
      if (!before) throw scheduleNotFound();
      const next: GroupScheduleDto = {
        ...before,
        ...input,
        location: input.location === undefined ? before.location : input.location,
      };
      if (!scheduleDurationOk(next.startTime, next.endTime)) {
        throw invalidField('endTime', 'must end 15-360 minutes after startTime');
      }
      assertNoOverlap(
        current.filter((s) => s.id !== scheduleId),
        next,
      );
      await tx.groupSchedule.update({
        where: { id: scheduleId },
        data: {
          weekday: next.weekday,
          startTime: toDbTime(next.startTime),
          endTime: toDbTime(next.endTime),
          location: next.location,
        },
      });
      await this.record(tx, ctx, meta, {
        action: 'UPDATE',
        entity: 'group_schedule',
        entityId: scheduleId,
        siteId: group.siteId,
        before: { groupId, ...scheduleSnapshot(before) },
        after: { groupId, ...scheduleSnapshot(next) },
      });
      return toGroupDto(await read(tx, groupId));
    });
  }

  async remove(
    ctx: AccessContext,
    groupId: string,
    scheduleId: string,
    meta: RequestMeta,
  ): Promise<void> {
    await this.prisma.client.$transaction(async (tx) => {
      const group = await lockGroup(tx, ctx, groupId);
      const before = (await schedulesOf(tx, groupId)).find((s) => s.id === scheduleId);
      if (!before) throw scheduleNotFound();
      await tx.groupSchedule.delete({ where: { id: scheduleId } });
      await this.record(tx, ctx, meta, {
        action: 'DELETE',
        entity: 'group_schedule',
        entityId: scheduleId,
        siteId: group.siteId,
        before: { groupId, ...scheduleSnapshot(before) },
      });
    });
  }

  private record(tx: Tx, ctx: AccessContext, meta: RequestMeta, entry: AuditEntry) {
    return this.audit.record(tx, { userId: ctx.userId, role: ctx.role }, entry, meta);
  }
}

async function schedulesOf(tx: Tx, groupId: string): Promise<GroupScheduleDto[]> {
  const rows = await tx.groupSchedule.findMany({
    where: { groupId },
    orderBy: SCHEDULE_ORDER,
    select: SCHEDULE_SELECT,
  });
  return rows.map(toScheduleDto);
}

function assertNoOverlap(
  existing: readonly GroupScheduleDto[],
  slot: Pick<GroupScheduleDto, 'weekday' | 'startTime' | 'endTime'>,
): void {
  const clash = existing.find((s) => slotsOverlap(s, slot));
  if (clash) {
    throw new AppException(HttpStatus.CONFLICT, 'SCHEDULE_OVERLAP', {
      detail: 'The slot overlaps another slot of this group on the same weekday.',
      extensions: { conflictingScheduleId: clash.id },
    });
  }
}
