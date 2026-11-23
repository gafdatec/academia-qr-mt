import { ANONYMIZED_GUARDIAN_NAME } from '@alq/shared';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  allowAuditRedaction,
  anonymizeAccount,
  anonymizedDocument,
  type Cutoffs,
  redactAudit,
  type Tx,
} from './retention.db.js';

const SYSTEM = { userId: null, role: null } as const;

/** Neutral contact that passes the CHECKs (phone format, lowercase email) and reaches nobody. */
const NO_PHONE = '000000000';
const NO_EMAIL = 'anonimizado@anonimizado.invalid';

/**
 * Guardians due: never anonymized, no link to a student that is not anonymized, and either at
 * least one link (all their children were anonymized) or no links at all and deleted 2 years ago.
 */
export async function dueGuardians(
  tx: Tx,
  cut: Cutoffs,
  limit: number,
  only: string | null = null,
): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT g.id FROM guardians g
     WHERE g.anonymized_at IS NULL
       AND (${only}::uuid IS NULL OR g.id = ${only}::uuid)
       AND NOT EXISTS (
         SELECT 1 FROM student_guardians sg JOIN students s ON s.id = sg.student_id
          WHERE sg.guardian_id = g.id AND s.anonymized_at IS NULL)
       AND (EXISTS (SELECT 1 FROM student_guardians sg WHERE sg.guardian_id = g.id)
            OR g.deleted_at < ${cut.leftBefore}::timestamptz)
     ORDER BY g.id
     LIMIT ${limit}`;
  return rows.map((r) => r.id);
}

/**
 * B19 · a guardian follows their last child: names, document, contact and portal account are
 * replaced; consent dates stay (proof of the legal basis while the data existed).
 */
@Injectable()
export class GuardianAnonymizer {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** false when the guardian is no longer due (a child was linked or reactivated meanwhile). */
  anonymize(guardianId: string, cut: Cutoffs): Promise<boolean> {
    return this.prisma.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM guardians WHERE id = ${guardianId}::uuid FOR UPDATE`;
      // Same rule as `dueGuardians`, checked again under the lock.
      if ((await dueGuardians(tx, cut, 1, guardianId)).length === 0) return false;
      const row = await tx.guardian.findUniqueOrThrow({
        where: { id: guardianId },
        select: { userId: true },
      });
      await allowAuditRedaction(tx);
      const account = await anonymizeAccount(tx, row.userId, cut.now);
      await tx.$executeRaw`
        UPDATE guardians
           SET first_name = ${ANONYMIZED_GUARDIAN_NAME.firstName},
               last_name = ${ANONYMIZED_GUARDIAN_NAME.lastName},
               document_type = 'OTHER', document_number = ${anonymizedDocument(guardianId)},
               phone = ${NO_PHONE}, email = ${NO_EMAIL}, address = NULL, notify_by_email = false,
               deleted_at = COALESCE(deleted_at, ${cut.now}::timestamptz),
               anonymized_at = ${cut.now}::timestamptz, updated_at = ${cut.now}::timestamptz
         WHERE id = ${guardianId}::uuid`;
      await redactAudit(tx, 'guardian', [guardianId]);
      await this.audit.record(tx, SYSTEM, {
        action: 'ANONYMIZE',
        entity: 'guardian',
        entityId: guardianId,
        after: {
          reason: 'retention: no children kept by the academy',
          account: account ? 'anonymized' : 'none',
        },
      });
      return true;
    });
  }
}
