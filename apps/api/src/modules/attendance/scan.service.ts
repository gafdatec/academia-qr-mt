import type { Prisma } from '@alq/database';
import {
  type AttendanceScanData,
  type AttendanceScanResultDto,
  type DebtSummaryDto,
  limaClock,
  openCheckInSlots,
  parseQrPayload,
} from '@alq/shared';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { type AccessContext, requireActiveSite } from '../../common/auth/access-context.js';
import { AppException } from '../../common/errors/app.exception.js';
import { Clock } from '../../infra/clock/clock.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { MailService } from '../../infra/mail/mail.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { type ObjectStorage, PHOTO_STORAGE } from '../../infra/storage/object-storage.js';
import { countAvailableCredits } from '../class-cancellations/makeup.db.js';
import type { Tx } from '../people/people.db.js';
import { toDbDate } from '../people/people.mapper.js';
import { QrVerifier } from '../qr/qr-verifier.js';
import { ATTENDANCE_SELECT, type AttendanceRow, toAttendanceDto } from './attendance.mapper.js';
import { queueAttendanceNotices } from './attendance-notices.js';
import {
  assertCallerDevice,
  assertStillValid,
  clientRefConflict,
  lockStudentAttendance,
  qrInvalid,
  qrRevoked,
  qrVersionAccepted,
  slotsOn,
} from './attendance-rules.js';
import { DebtService } from './debt.service.js';
import { assertStanding, enrollmentStanding } from './enrollment-standing.js';

const SCAN_STUDENT_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  status: true,
  qrVersion: true,
  qrRotatedAt: true,
  photoPath: true,
  site: {
    select: {
      id: true,
      name: true,
      checkInOpensMinutesBefore: true,
      lateToleranceMinutes: true,
      paymentGraceDays: true,
      sendAttendanceEmails: true,
    },
  },
} as const;

type ScanStudent = Prisma.StudentGetPayload<{ select: typeof SCAN_STUDENT_SELECT }>;

/** A QR check-in. `capturedAt` = offline capture, already clock-corrected (B9). */
export interface CheckInCommand extends AttendanceScanData {
  capturedAt?: Date;
}

export interface CheckInOutcome {
  kind: AttendanceScanResultDto['result'];
  row: AttendanceRow;
  student: ScanStudent;
  /** Absent for a clientRef replay (computed by the caller when needed). */
  debt?: DebtSummaryDto;
}

/**
 * Online QR check-in at the active site (ARQUITECTURA §7.2). The server decides everything:
 * signature, current QR version, student state, enrollment in force (B13: not ended, paused or
 * on leave), today's slot and lateness, overdue debt (alert only). Idempotent: one attendance per student/group/day and per `clientRef`.
 */
@Injectable()
export class ScanService {
  private readonly logger = new Logger(ScanService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly verifier: QrVerifier,
    private readonly debts: DebtService,
    private readonly clock: Clock,
    @Inject(PHOTO_STORAGE) private readonly storage: ObjectStorage,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly mail: MailService,
  ) {}

  async scan(ctx: AccessContext, input: AttendanceScanData): Promise<AttendanceScanResultDto> {
    const out = await this.checkIn(ctx, input);
    return this.result(out.kind, out.row, out.student, out.debt);
  }

  /**
   * The check-in rules shared by the online scan and the offline sync (B9). Offline commands
   * pass the corrected `capturedAt`: the window, the session date and the debt snapshot are
   * computed at that instant, a QR replaced after the capture is still accepted and an
   * enrollment ended after it still counts. Throws AppException for every refusal.
   */
  async checkIn(ctx: AccessContext, input: CheckInCommand): Promise<CheckInOutcome> {
    const siteId = requireActiveSite(ctx);
    const qr = parseQrPayload(input.qr);
    if (!qr || !(await this.verifier.verify(qr))) throw qrInvalid();
    const db = this.prisma.client;
    if (input.deviceId) await assertCallerDevice(db, ctx, input.deviceId);

    const student = await db.student.findFirst({
      // The active site was validated against the caller's scope by SiteScopeGuard.
      where: { id: qr.studentId, siteId, deletedAt: null },
      select: SCAN_STUDENT_SELECT,
    });
    if (!student) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', {
        detail: 'The student is not registered at this site.',
      });
    }
    const person = { id: student.id, firstName: student.firstName, lastName: student.lastName };
    const capturedAt = input.capturedAt ?? null;
    const replay = await this.replay(db, input.clientRef, student.id);
    if (replay) return { kind: 'ALREADY_RECORDED', row: replay, student };

    if (!qrVersionAccepted(student, qr.qrVersion, capturedAt)) throw qrRevoked(person);
    if (student.status !== 'ACTIVE') {
      throw new AppException(HttpStatus.CONFLICT, 'STUDENT_NOT_ACTIVE', {
        detail: 'The student is not active.',
        extensions: { student: person },
      });
    }

    const now = this.clock.now();
    const at = capturedAt ?? now;
    const lima = limaClock(at);
    // B13: a student without an enrollment in force (ended, paused, on leave) never checks in.
    assertStanding(await enrollmentStanding(db, student.id, siteId, lima.date, capturedAt), person);
    const slots = await slotsOn(db, student.id, siteId, lima.date, lima.weekday, capturedAt);
    const open = openCheckInSlots(slots, lima.minutes, student.site);
    if (open.length === 0) {
      throw new AppException(HttpStatus.CONFLICT, 'NO_CLASS_NOW', {
        detail: 'The student has no class at this time. Record the attendance manually if needed.',
        extensions: {
          student: person,
          // B10: credits for a makeup class (manual record with makeupCreditId).
          makeupCredits: await countAvailableCredits(db, student.id, siteId, lima.date),
          todaySlots: slots
            .sort((a, b) => a.startTime.localeCompare(b.startTime))
            .map(({ groupId, groupName, startTime, endTime }) => ({
              groupId,
              groupName,
              startTime,
              endTime,
            })),
        },
      });
    }
    const debt = await this.debts.summary(student.id, lima.date, student.site.paymentGraceDays);

    const { kind, row } = await db.$transaction(async (tx) => {
      await lockStudentAttendance(tx, student.id);
      const again = await this.replay(tx, input.clientRef, student.id);
      if (again) return { kind: 'ALREADY_RECORDED' as const, row: again };
      // B8-01: re-check the QR version and state under the student row lock (FOR SHARE waits
      // for a concurrent rotation/delete, which take FOR UPDATE): a code revoked after the
      // first read is never accepted.
      await assertStillValid(tx, student.id, qr.qrVersion, person, capturedAt);
      const existing = await tx.attendance.findMany({
        where: {
          studentId: student.id,
          sessionDate: toDbDate(lima.date),
          groupId: { in: open.map((s) => s.groupId) },
        },
        select: ATTENDANCE_SELECT,
      });
      const done = new Set(existing.map((a) => a.groupId));
      const slot = open.find((s) => !done.has(s.groupId));
      if (!slot) {
        const first = existing.find((a) => a.groupId === open[0]?.groupId) ?? existing[0];
        if (!first) throw new Error('unreachable: open slots without attendance');
        return { kind: 'ALREADY_RECORDED' as const, row: first };
      }
      const created = await tx.attendance.create({
        data: {
          studentId: student.id,
          siteId,
          groupId: slot.groupId,
          groupScheduleId: slot.scheduleId,
          sessionDate: toDbDate(lima.date),
          checkedInAt: at,
          status: slot.status,
          method: 'QR',
          recordedById: ctx.userId,
          hadOverdueDebt: debt.hasOverdue,
          clientRef: input.clientRef,
          deviceId: input.deviceId ?? null,
          capturedOffline: !!capturedAt,
          syncedAt: capturedAt ? now : null,
        },
        select: ATTENDANCE_SELECT,
      });
      await this.notify(tx, created, student.site, debt);
      return { kind: 'RECORDED' as const, row: created };
    });
    if (kind === 'RECORDED') this.mail.kick();
    return { kind, row, student, debt };
  }

  /** Same clientRef again: the same student's record, or a conflict (another student). */
  private async replay(
    db: Pick<Tx, 'attendance'>,
    clientRef: string,
    studentId: string,
  ): Promise<AttendanceRow | null> {
    const row = await db.attendance.findFirst({ where: { clientRef }, select: ATTENDANCE_SELECT });
    if (row && row.studentId !== studentId) throw clientRefConflict();
    return row;
  }

  private notify(
    tx: Tx,
    row: AttendanceRow,
    site: { id: string; name: string; sendAttendanceEmails: boolean },
    debt: DebtSummaryDto,
  ) {
    return queueAttendanceNotices(
      tx,
      {
        attendanceId: row.id,
        siteId: site.id,
        siteName: site.name,
        sendEmails: site.sendAttendanceEmails,
        student: row.student,
        groupName: row.group.name,
        sessionDate: toAttendanceDto(row, true).sessionDate,
        checkedInAt: row.checkedInAt,
        status: row.status,
        debt,
      },
      this.mail,
    );
  }

  private async result(
    kind: AttendanceScanResultDto['result'],
    row: AttendanceRow,
    student: {
      id: string;
      firstName: string;
      lastName: string;
      photoPath: string | null;
      site: { paymentGraceDays: number };
    },
    debt?: DebtSummaryDto,
  ): Promise<AttendanceScanResultDto> {
    const summary =
      debt ??
      (await this.debts.summary(
        student.id,
        limaClock(this.clock.now()).date,
        student.site.paymentGraceDays,
      ));
    return {
      result: kind,
      attendance: toAttendanceDto(row, true),
      student: {
        id: student.id,
        firstName: student.firstName,
        lastName: student.lastName,
        photoUrl: await this.photoUrl(student.photoPath),
      },
      debt: summary,
    };
  }

  /** Short-lived signed URL; a storage outage must never block the check-in. */
  private async photoUrl(path: string | null): Promise<string | null> {
    if (!path) return null;
    try {
      return await this.storage.signedUrl(path, this.config.STORAGE_SIGNED_URL_TTL_SECONDS);
    } catch (error) {
      // No path or student data in the log (B8-04).
      this.logger.warn(
        `photo signed URL failed (${error instanceof Error ? error.name : 'unknown'})`,
      );
      return null;
    }
  }
}
