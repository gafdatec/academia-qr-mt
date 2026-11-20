import {
  addDaysIso,
  CANCELLATION_MAX_DAYS_AHEAD,
  CANCELLATION_MAX_DAYS_BACK,
  type ClassCancellationCreateData,
  type ClassCancellationDto,
  type ClassCancellationRevokeData,
  limaClock,
  weekdayOf,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import { type AccessContext, scopeWhere } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { Clock } from '../../infra/clock/clock.js';
import { MailService } from '../../infra/mail/mail.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ddmmyyyy, queueFamilyNotice } from '../billing/family-notices.js';
import { fromDbTime, lockGroup } from '../groups/catalog.db.js';
import type { Tx } from '../people/people.db.js';
import { toDbDate } from '../people/people.mapper.js';
import { invalidField } from '../students/students.rules.js';
import {
  CANCELLATION_SELECT,
  type CancellationRow,
  toCancellationDto,
} from './class-cancellations.mapper.js';

export const cancellationNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Class cancellation not found.' });

/**
 * Classes cancelled by the academy (ARQUITECTURA §7.3, client rule 2026-11-09): every student
 * with an ACTIVE enrollment in the session gets a makeup credit valid `site.makeupCreditDays`;
 * the payment date never changes. Revoking a cancellation revokes the unused credits.
 */
@Injectable()
export class ClassCancellationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly mail: MailService,
  ) {}

  async create(
    ctx: AccessContext,
    input: ClassCancellationCreateData,
    meta: RequestMeta,
  ): Promise<ClassCancellationDto> {
    const today = limaClock(this.clock.now()).date;
    const date = input.sessionDate;
    if (date < addDaysIso(today, -CANCELLATION_MAX_DAYS_BACK)) {
      throw invalidField(
        'sessionDate',
        `must be within the last ${CANCELLATION_MAX_DAYS_BACK} days`,
      );
    }
    if (date > addDaysIso(today, CANCELLATION_MAX_DAYS_AHEAD)) {
      throw invalidField(
        'sessionDate',
        `must be at most ${CANCELLATION_MAX_DAYS_AHEAD} days ahead`,
      );
    }
    const row = await this.prisma.client.$transaction(async (tx) => {
      // The group row lock serializes cancellations of the same group.
      const group = await lockGroup(tx, ctx, input.groupId);
      const slots = await tx.groupSchedule.findMany({
        where: { groupId: group.id, weekday: weekdayOf(date) },
        select: { id: true },
      });
      const scheduleId = input.groupScheduleId ?? null;
      if (slots.length === 0 || (scheduleId && !slots.some((s) => s.id === scheduleId))) {
        throw new AppException(HttpStatus.CONFLICT, 'NO_CLASS_ON_DATE', {
          detail: 'The group has no class on that date (or in that slot).',
        });
      }
      await this.assertNotCancelled(tx, group.id, date, scheduleId);
      const site = await tx.site.findUniqueOrThrow({
        where: { id: group.siteId },
        select: { name: true, makeupCreditDays: true },
      });
      const day = toDbDate(date);
      const enrolled = await tx.enrollment.findMany({
        where: {
          groupId: group.id,
          status: 'ACTIVE',
          startDate: { lte: day },
          student: { status: 'ACTIVE', deletedAt: null },
        },
        select: { studentId: true },
        distinct: ['studentId'],
      });
      const created = await tx.classCancellation.create({
        data: {
          siteId: group.siteId,
          groupId: group.id,
          groupScheduleId: scheduleId,
          sessionDate: day,
          reason: input.reason,
          createdById: ctx.userId,
        },
        select: { id: true },
      });
      // ISO dates compare as strings: credits run from the later of the session and today.
      const from = [date, today].sort()[1] ?? today;
      const expiresOn = toDbDate(addDaysIso(from, site.makeupCreditDays));
      if (enrolled.length > 0) {
        await tx.makeupCredit.createMany({
          data: enrolled.map((e) => ({
            studentId: e.studentId,
            siteId: group.siteId,
            cancellationId: created.id,
            expiresOn,
          })),
        });
      }
      const after = await tx.classCancellation.findUniqueOrThrow({
        where: { id: created.id },
        select: CANCELLATION_SELECT,
      });
      await this.audit.record(
        tx,
        { userId: ctx.userId, role: ctx.role },
        {
          action: 'CLASS_CANCELLED',
          entity: 'class_cancellation',
          entityId: created.id,
          siteId: group.siteId,
          after: {
            groupId: group.id,
            groupScheduleId: scheduleId,
            sessionDate: date,
            reason: input.reason,
            credits: enrolled.length,
          },
        },
        meta,
      );
      for (const e of enrolled) await this.notify(tx, after, e.studentId, site.name, expiresOn);
      return after;
    });
    this.mail.kick();
    return toCancellationDto(row);
  }

  async revoke(
    ctx: AccessContext,
    id: string,
    input: ClassCancellationRevokeData,
    meta: RequestMeta,
  ): Promise<ClassCancellationDto> {
    const row = await this.prisma.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM class_cancellations WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await tx.classCancellation.findFirst({
        where: { AND: [{ id }, scopeWhere(ctx)] },
        select: { revokedAt: true, siteId: true },
      });
      if (!before) throw cancellationNotFound();
      if (before.revokedAt) {
        throw new AppException(HttpStatus.CONFLICT, 'CANCELLATION_REVOKED', {
          detail: 'The cancellation was already revoked.',
        });
      }
      const now = this.clock.now();
      await tx.classCancellation.update({
        where: { id },
        data: { revokedAt: now, revokedById: ctx.userId, revokeReason: input.reason },
      });
      const revoked = await tx.makeupCredit.updateMany({
        where: { cancellationId: id, usedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.audit.record(
        tx,
        { userId: ctx.userId, role: ctx.role },
        {
          action: 'UPDATE',
          entity: 'class_cancellation',
          entityId: id,
          siteId: before.siteId,
          before: { revokedAt: null },
          after: { revoked: true, reason: input.reason, creditsRevoked: revoked.count },
        },
        meta,
      );
      return tx.classCancellation.findUniqueOrThrow({ where: { id }, select: CANCELLATION_SELECT });
    });
    return toCancellationDto(row);
  }

  /** One live cancellation per group/day/slot; a whole-day one excludes slot ones and back. */
  private async assertNotCancelled(
    tx: Tx,
    groupId: string,
    date: string,
    scheduleId: string | null,
  ): Promise<void> {
    const live = await tx.classCancellation.findMany({
      where: { groupId, sessionDate: toDbDate(date), revokedAt: null },
      select: { id: true, groupScheduleId: true },
    });
    const clash = live.find(
      (c) => scheduleId === null || c.groupScheduleId === null || c.groupScheduleId === scheduleId,
    );
    if (clash) {
      throw new AppException(HttpStatus.CONFLICT, 'CLASS_ALREADY_CANCELLED', {
        detail: 'That class is already cancelled.',
        extensions: { cancellationId: clash.id },
      });
    }
  }

  private notify(
    tx: Tx,
    row: CancellationRow,
    studentId: string,
    siteName: string,
    expiresOn: Date,
  ) {
    const date = row.sessionDate.toISOString().slice(0, 10);
    const until = expiresOn.toISOString().slice(0, 10);
    const slot = row.groupSchedule
      ? ` (${fromDbTime(row.groupSchedule.startTime)}–${fromDbTime(row.groupSchedule.endTime)})`
      : '';
    return queueFamilyNotice(
      tx,
      {
        studentId,
        siteId: row.siteId,
        type: 'CLASS_CANCELLED',
        template: 'CLASS_CANCELLED',
        title: 'Clase cancelada',
        body:
          `La clase de ${row.group.name}${slot} del ${ddmmyyyy(date)} en ${siteName} fue ` +
          `cancelada: ${row.reason}. Tiene una clase de recuperación hasta el ${ddmmyyyy(until)}.`,
        subject: `Clase cancelada – ${row.group.name} – ${siteName}`,
        payload: {
          cancellationId: row.id,
          siteName,
          groupName: row.group.name,
          sessionDate: date,
          reason: row.reason,
          makeupUntil: until,
        },
        data: { cancellationId: row.id },
        idempotencyKey: `class-cancellation:${row.id}:${studentId}`,
        relatedEntity: 'class_cancellation',
        relatedId: row.id,
      },
      this.mail,
    );
  }
}
