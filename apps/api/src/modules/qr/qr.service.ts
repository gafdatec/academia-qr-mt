import { QR_MAX_VERSION, type QrCodeDto, type QrRotateData } from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { lockStudent, studentNotFound } from '../people/people.db.js';
import { studentVisibleWhere } from '../people/people-scope.js';
import { QrSigner } from './qr-signer.js';
import { qrSvg } from './qr-svg.js';

interface QrRow {
  id: string;
  qrVersion: number;
  qrRotatedAt: Date | null;
}

/**
 * Student QR codes: read by whoever may see the student (staff in scope, their guardians, the
 * student), rotated by managers. Rotating bumps `qrVersion` so every copy of the old code
 * (screenshots, lost phones) is refused at the scanner with QR_REVOKED.
 */
@Injectable()
export class QrService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly signer: QrSigner,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  async get(ctx: AccessContext, studentId: string): Promise<QrCodeDto> {
    const row = await this.prisma.client.student.findFirst({
      where: { AND: [{ id: studentId }, studentVisibleWhere(ctx)], deletedAt: null },
      select: { id: true, qrVersion: true, qrRotatedAt: true },
    });
    if (!row) throw studentNotFound();
    return this.toDto(row);
  }

  async rotate(
    ctx: AccessContext,
    studentId: string,
    input: QrRotateData,
    meta: RequestMeta,
  ): Promise<QrCodeDto> {
    const row = await this.prisma.client.$transaction(async (tx) => {
      await lockStudent(tx, ctx, studentId);
      const current = await tx.student.findUniqueOrThrow({
        where: { id: studentId },
        select: { qrVersion: true, siteId: true },
      });
      if (current.qrVersion >= QR_MAX_VERSION) {
        throw new AppException(HttpStatus.CONFLICT, 'CONFLICT', {
          detail: 'The QR of this student cannot be rotated any more.',
        });
      }
      const updated = await tx.student.update({
        where: { id: studentId },
        data: { qrVersion: { increment: 1 }, qrRotatedAt: this.clock.now() },
        select: { id: true, qrVersion: true, qrRotatedAt: true },
      });
      await this.audit.record(
        tx,
        { userId: ctx.userId, role: ctx.role },
        {
          action: 'QR_ROTATED',
          entity: 'student',
          entityId: studentId,
          siteId: current.siteId,
          before: { qrVersion: current.qrVersion },
          after: {
            qrVersion: updated.qrVersion,
            ...(input.reason ? { reason: input.reason } : {}),
          },
        },
        meta,
      );
      return updated;
    });
    return this.toDto(row);
  }

  private async toDto(row: QrRow): Promise<QrCodeDto> {
    const payload = this.signer.payload(row.id, row.qrVersion);
    return {
      studentId: row.id,
      qrVersion: row.qrVersion,
      rotatedAt: row.qrRotatedAt ? row.qrRotatedAt.toISOString() : null,
      payload,
      svg: await qrSvg(payload),
    };
  }
}
