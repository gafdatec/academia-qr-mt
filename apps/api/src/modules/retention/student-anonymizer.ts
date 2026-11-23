import { ANONYMIZED_STUDENT_NAME, ANONYMIZED_TEXT, type PayerSnapshot } from '@alq/shared';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { lockBilling } from '../billing/billing.db.js';
import {
  allowAuditRedaction,
  anonymizeAccount,
  anonymizedDocument,
  type Cutoffs,
  redactAudit,
  scrubStudentAudit,
  type Tx,
} from './retention.db.js';

const SYSTEM = { userId: null, role: null } as const;

interface Locked {
  site_id: string;
  user_id: string | null;
  photo_path: string | null;
  first_name: string;
  last_name: string;
}

/**
 * B19 · one student whose 2 years after leaving are over (and who was announced 30 days ago).
 * One transaction: payments keep the payer (5 years) and lose free text, free text of the
 * student's records becomes "Anonimizado", the portal account is anonymized, the student row
 * gets neutral values and a new QR version, and the audit snapshots are redacted. The photo
 * object must already be gone from the bucket (`RetentionService`); the reference is cleared.
 */
@Injectable()
export class StudentAnonymizer {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** false when the student is no longer due (reactivated, already done) — nothing changed. */
  anonymize(studentId: string, cut: Cutoffs): Promise<boolean> {
    return this.prisma.client.$transaction(async (tx) => {
      // Billing lock first (same order as payments), then the row: no write races the change.
      await lockBilling(tx, studentId);
      const rows = await tx.$queryRaw<Locked[]>`
        SELECT site_id, user_id, photo_path, first_name, last_name FROM students
         WHERE id = ${studentId}::uuid AND anonymized_at IS NULL
           AND left_at < ${cut.leftBefore}::timestamptz
           AND purge_notice_at < ${cut.noticedBefore}::timestamptz
         FOR UPDATE`;
      const row = rows[0];
      if (!row) return false;
      await allowAuditRedaction(tx);
      const payments = await this.payments(tx, studentId, row, cut);
      await this.freeText(tx, studentId);
      await scrubStudentAudit(tx, studentId);
      const account = await anonymizeAccount(tx, row.user_id, cut.now);
      await tx.$executeRaw`
        UPDATE students
           SET first_name = ${ANONYMIZED_STUDENT_NAME.firstName},
               last_name = ${ANONYMIZED_STUDENT_NAME.lastName},
               document_type = 'OTHER', document_number = ${anonymizedDocument(studentId)},
               birth_date = date_trunc('year', birth_date)::date,
               photo_path = NULL, notes = NULL, status = 'WITHDRAWN',
               qr_version = qr_version + 1, qr_rotated_at = ${cut.now}::timestamptz,
               deleted_at = COALESCE(deleted_at, ${cut.now}::timestamptz),
               anonymized_at = ${cut.now}::timestamptz, updated_at = ${cut.now}::timestamptz
         WHERE id = ${studentId}::uuid`;
      await redactAudit(tx, 'student', [studentId]);
      await this.audit.record(tx, SYSTEM, {
        action: 'ANONYMIZE',
        entity: 'student',
        entityId: studentId,
        siteId: row.site_id,
        after: {
          reason: 'retention: 2 years after leaving',
          paymentsWithPayer: payments.kept,
          paymentsPayerCleared: payments.cleared,
          account: account ? 'anonymized' : 'none',
          photo: row.photo_path ? 'removed' : 'none',
          qr: 'rotated',
        },
      });
      return true;
    });
  }

  /**
   * Payments inside the tax period keep the payer (student name + primary guardian); older ones
   * are cleared now. Notes and void reasons are free text and go in both cases.
   */
  private async payments(tx: Tx, studentId: string, row: Locked, cut: Cutoffs) {
    const primary = await tx.studentGuardian.findFirst({
      where: { studentId, isPrimary: true },
      select: {
        guardian: {
          select: {
            firstName: true,
            lastName: true,
            documentType: true,
            documentNumber: true,
            anonymizedAt: true,
          },
        },
      },
    });
    const g = primary?.guardian && !primary.guardian.anonymizedAt ? primary.guardian : null;
    const payer: PayerSnapshot = {
      studentFirstName: row.first_name,
      studentLastName: row.last_name,
      guardianName: g ? `${g.firstName} ${g.lastName}` : null,
      guardianDocumentType: g?.documentType ?? null,
      guardianDocumentNumber: g?.documentNumber ?? null,
    };
    const voidText = ANONYMIZED_TEXT;
    const kept = await tx.$executeRaw`
      UPDATE payments
         SET payer_snapshot = ${JSON.stringify(payer)}::jsonb, notes = NULL,
             void_reason = CASE WHEN void_reason IS NULL THEN NULL ELSE ${voidText} END,
             updated_at = ${cut.now}::timestamptz
       WHERE student_id = ${studentId}::uuid AND payer_cleared_at IS NULL
         AND paid_at >= ${cut.paidBefore}::timestamptz`;
    const cleared = await tx.$executeRaw`
      UPDATE payments
         SET payer_snapshot = NULL, notes = NULL,
             void_reason = CASE WHEN void_reason IS NULL THEN NULL ELSE ${voidText} END,
             payer_cleared_at = ${cut.now}::timestamptz, updated_at = ${cut.now}::timestamptz
       WHERE student_id = ${studentId}::uuid AND payer_cleared_at IS NULL
         AND paid_at < ${cut.paidBefore}::timestamptz`;
    return { kept, cleared };
  }

  /** Staff notes on the student's records (CHECKs need a reason where one is mandatory). */
  private async freeText(tx: Tx, studentId: string): Promise<void> {
    const t = ANONYMIZED_TEXT;
    await tx.$executeRaw`
      UPDATE attendances SET notes = CASE WHEN method = 'MANUAL' THEN ${t} ELSE NULL END
       WHERE student_id = ${studentId}::uuid AND notes IS NOT NULL`;
    await tx.$executeRaw`
      UPDATE enrollments SET discount_reason = ${t}
       WHERE student_id = ${studentId}::uuid AND discount_reason IS NOT NULL`;
    await tx.$executeRaw`
      UPDATE charges SET waived_reason = ${t}
       WHERE student_id = ${studentId}::uuid AND waived_reason IS NOT NULL`;
    await tx.$executeRaw`
      UPDATE enrollment_leaves
         SET reason = ${t}, cancel_reason = CASE WHEN cancel_reason IS NULL THEN NULL ELSE ${t} END
       WHERE student_id = ${studentId}::uuid`;
    await tx.$executeRaw`
      UPDATE uniform_deliveries
         SET notes = NULL,
             revoke_reason = CASE WHEN revoke_reason IS NULL THEN NULL ELSE ${t} END
       WHERE student_id = ${studentId}::uuid
         AND (notes IS NOT NULL OR revoke_reason IS NOT NULL)`;
  }
}
