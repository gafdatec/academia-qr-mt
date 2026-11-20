import {
  type AttendancePersonRef,
  type OfflineCommand,
  type OfflineCommandResultDto,
  OfflineCommandSchema,
  type OfflineOutcome,
  type OfflineSyncData,
  type OfflineSyncResultDto,
} from '@alq/shared';
import { Inject, Injectable } from '@nestjs/common';
import { type AccessContext, requireActiveSite } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { Clock } from '../../infra/clock/clock.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { ATTENDANCE_SELECT, toAttendanceDto } from '../attendance/attendance.mapper.js';
import { ManualAttendanceService } from '../attendance/manual-attendance.service.js';
import { ScanService } from '../attendance/scan.service.js';
import { AuditService } from '../audit/audit.service.js';
import { PaymentsService } from '../billing/payments.service.js';
import { DevicesService } from '../devices/devices.service.js';
import { classify, correctCapture } from './sync-rules.js';

type Result = OfflineCommandResultDto;

/** Applied attendance ids kept in the OFFLINE_SYNC audit entry (one entry per batch). */
const AUDIT_MAX_IDS = 100;

function stringField(raw: Record<string, unknown>, key: string): string | null {
  const v = raw[key];
  return typeof v === 'string' ? v.slice(0, 64) : null;
}

/**
 * `POST /offline/sync` (ARQUITECTURA §7.6): applies the queued commands of one registered,
 * non-revoked device of the caller at the active site. Each command is validated and applied
 * on its own (one transaction each, through the same rules as the online endpoints) and gets
 * `applied | duplicate | conflict | rejected`; the batch is idempotent on `clientRef`.
 * Commands run in capture order (corrected clock), so the first capture wins.
 */
@Injectable()
export class OfflineSyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scans: ScanService,
    private readonly manual: ManualAttendanceService,
    private readonly payments: PaymentsService,
    private readonly devices: DevicesService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async sync(
    ctx: AccessContext,
    input: OfflineSyncData,
    meta: RequestMeta,
  ): Promise<OfflineSyncResultDto> {
    const siteId = requireActiveSite(ctx);
    await this.devices.assertUsable(input.deviceId, ctx.userId);
    const serverNow = this.clock.now();
    const skewMs = serverNow.getTime() - Date.parse(input.deviceNow);

    const results: Result[] = [];
    const valid: Array<{ index: number; cmd: OfflineCommand }> = [];
    input.commands.forEach((raw, index) => {
      const parsed = OfflineCommandSchema.safeParse(raw);
      if (parsed.success) valid.push({ index, cmd: parsed.data });
      else results.push(this.invalid(index, raw, parsed.error.issues));
    });
    valid.sort(
      (a, b) => Date.parse(a.cmd.capturedAt) - Date.parse(b.cmd.capturedAt) || a.index - b.index,
    );

    let fatal: unknown = null;
    for (const { index, cmd } of valid) {
      try {
        // B9-02: re-check the device before EVERY command (scan and manual alike): a revocation
        // committed during the batch stops it (403, applied commands stay and are audited).
        await this.devices.assertUsable(input.deviceId, ctx.userId);
        const at = correctCapture(
          cmd.capturedAt,
          skewMs,
          serverNow,
          this.config.OFFLINE_MAX_AGE_HOURS,
        );
        results.push(await this.apply(ctx, input.deviceId, index, cmd, at, meta));
      } catch (error) {
        const c = classify(error);
        if (!c) {
          fatal = error;
          break;
        }
        results.push({
          ...this.base(index, cmd),
          outcome: c.outcome,
          code: c.code,
          detail: c.detail,
          attendance: c.attendanceId ? await this.load(c.attendanceId) : null,
          payment: null,
          student: c.student,
        });
      }
    }
    results.sort((a, b) => a.index - b.index);
    const summary = { applied: 0, duplicate: 0, conflict: 0, rejected: 0 } satisfies Record<
      OfflineOutcome,
      number
    >;
    for (const r of results) summary[r.outcome]++;
    await this.bookkeeping(ctx, siteId, input.deviceId, serverNow, skewMs, results, summary, meta);
    if (fatal) throw fatal;
    return { serverTime: serverNow.toISOString(), clockSkewMs: skewMs, summary, results };
  }

  private async apply(
    ctx: AccessContext,
    deviceId: string,
    index: number,
    cmd: OfflineCommand,
    capturedAt: Date,
    meta: RequestMeta,
  ): Promise<Result> {
    const base = { ...this.base(index, cmd), capturedAt: capturedAt.toISOString() };
    if (cmd.type === 'ATTENDANCE_SCAN') {
      const out = await this.scans.checkIn(ctx, {
        qr: cmd.payload.qr,
        clientRef: cmd.clientRef,
        deviceId,
        capturedAt,
      });
      const recorded = out.kind === 'RECORDED';
      const person: AttendancePersonRef = out.row.student;
      return {
        ...base,
        outcome: recorded ? 'applied' : 'duplicate',
        code: recorded ? null : 'ALREADY_RECORDED',
        detail: null,
        attendance: toAttendanceDto(out.row, true),
        payment: null,
        student: person,
      };
    }
    if (cmd.type === 'PAYMENT') {
      // B10: same rules as POST /payments; paidAt = corrected capture instant.
      const { provisionalNumber, ...payment } = cmd.payload;
      const out = await this.payments.create(ctx, { ...payment, clientRef: cmd.clientRef }, meta, {
        capturedAt,
        deviceId,
        provisionalNumber,
      });
      return {
        ...base,
        outcome: out.replayed ? 'duplicate' : 'applied',
        code: out.replayed ? 'ALREADY_RECORDED' : null,
        detail: null,
        attendance: null,
        payment: out.payment,
        student: out.payment.student,
      };
    }
    const existed = await this.prisma.client.attendance.findUnique({
      where: { clientRef: cmd.clientRef },
      select: { id: true },
    });
    const dto = await this.manual.create(ctx, { ...cmd.payload, clientRef: cmd.clientRef }, meta, {
      capturedAt,
      deviceId,
    });
    return {
      ...base,
      outcome: existed ? 'duplicate' : 'applied',
      code: existed ? 'ALREADY_RECORDED' : null,
      detail: null,
      attendance: dto,
      payment: null,
      student: dto.student,
    };
  }

  private base(index: number, cmd: OfflineCommand) {
    return { index, clientRef: cmd.clientRef, type: cmd.type, capturedAt: null };
  }

  private invalid(
    index: number,
    raw: Record<string, unknown>,
    issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>,
  ): Result {
    const type = stringField(raw, 'type');
    const first = issues[0];
    return {
      index,
      clientRef: stringField(raw, 'clientRef'),
      type:
        type === 'ATTENDANCE_SCAN' || type === 'ATTENDANCE_MANUAL' || type === 'PAYMENT'
          ? type
          : null,
      capturedAt: null,
      outcome: 'rejected',
      code: 'VALIDATION_FAILED',
      detail: first ? `${first.path.map(String).join('.') || 'command'}: ${first.message}` : null,
      attendance: null,
      payment: null,
      student: null,
    };
  }

  private async load(id: string) {
    const row = await this.prisma.client.attendance.findUnique({
      where: { id },
      select: ATTENDANCE_SELECT,
    });
    return row ? toAttendanceDto(row, true) : null;
  }

  /** Device timestamps, one OFFLINE_SYNC audit entry, and an in-app notice on conflicts. */
  private async bookkeeping(
    ctx: AccessContext,
    siteId: string,
    deviceId: string,
    now: Date,
    skewMs: number,
    results: Result[],
    summary: Record<OfflineOutcome, number>,
    meta: RequestMeta,
  ): Promise<void> {
    const db = this.prisma.client;
    // updateMany + revokedAt: null: a device revoked during the batch keeps its last sync time.
    await db.device.updateMany({
      where: { id: deviceId, revokedAt: null },
      data: { lastSyncAt: now, lastSeenAt: now },
    });
    const applied = results.flatMap((r) =>
      r.outcome === 'applied' && r.attendance ? [r.attendance.id] : [],
    );
    const paid = results.flatMap((r) =>
      r.outcome === 'applied' && r.payment ? [r.payment.id] : [],
    );
    await this.audit.recordSafe(
      { userId: ctx.userId, role: ctx.role },
      {
        action: 'OFFLINE_SYNC',
        entity: 'device',
        entityId: deviceId,
        siteId,
        // Ids and counts only (no names, no QR payloads).
        after: {
          commands: results.length,
          ...summary,
          clockSkewMs: skewMs,
          appliedAttendanceIds: applied.slice(0, AUDIT_MAX_IDS),
          appliedPaymentIds: paid.slice(0, AUDIT_MAX_IDS),
        },
      },
      meta,
    );
    if (summary.conflict > 0) {
      await db.notification.create({
        data: {
          userId: ctx.userId,
          siteId,
          type: 'SYSTEM',
          title: 'Sincronización con conflictos',
          body: `${summary.conflict} registro(s) sin conexión necesitan revisión.`,
          data: { deviceId, conflicts: summary.conflict },
        },
      });
    }
  }
}
