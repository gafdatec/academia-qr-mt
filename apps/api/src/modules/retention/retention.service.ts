import { Prisma } from '@alq/database';
import { type PurgeRunResultDto, RETENTION_POLICY } from '@alq/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { type ObjectStorage, PHOTO_STORAGE } from '../../infra/storage/object-storage.js';
import { AuditService } from '../audit/audit.service.js';
import { dueGuardians, GuardianAnonymizer } from './guardian-anonymizer.js';
import { type Cutoffs, cutoffs } from './retention.db.js';
import { RetentionNotices } from './retention-notices.js';
import { StudentAnonymizer } from './student-anonymizer.js';

const SYSTEM = { userId: null, role: null } as const;

/** Students whose 2 years are over AND whose 30-day notice is over. */
const dueStudentsWhere = (cut: Cutoffs) => Prisma.sql`
  anonymized_at IS NULL
  AND left_at < ${cut.leftBefore}::timestamptz
  AND purge_notice_at < ${cut.noticedBefore}::timestamptz`;

/** Payments of anonymized students whose 5 tax years are over. */
const duePaymentsWhere = (cut: Cutoffs) => Prisma.sql`
  p.payer_cleared_at IS NULL AND p.paid_at < ${cut.paidBefore}::timestamptz
  AND EXISTS (SELECT 1 FROM students s WHERE s.id = p.student_id AND s.anonymized_at IS NOT NULL)`;

/**
 * B19 · `POST /cron/purge` (daily, Railway `cron-purge`). Order: notices → students → their
 * guardians → payers older than 5 years. Each person is one transaction; the batch is
 * `RETENTION_POLICY.batchSize` students and the next run continues. `dryRun` only counts.
 * Logs carry counts only (no ids, names or keys: personal data of minors).
 */
@Injectable()
export class RetentionService {
  private readonly logger = new Logger(RetentionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly notices: RetentionNotices,
    private readonly students: StudentAnonymizer,
    private readonly guardians: GuardianAnonymizer,
    @Inject(PHOTO_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  async run(dryRun: boolean): Promise<PurgeRunResultDto> {
    const cut = cutoffs(this.clock.now());
    if (dryRun) return this.preview(cut);
    const { noticed, messages } = await this.notices.run(cut);
    const batch = RETENTION_POLICY.batchSize;
    const due = await this.prisma.client.$queryRaw<{ id: string; photo_path: string | null }[]>`
      SELECT id, photo_path FROM students WHERE ${dueStudentsWhere(cut)}
       ORDER BY left_at, id LIMIT ${batch}`;
    let students = 0;
    let photoErrors = 0;
    for (const row of due) {
      // Object first, reference after (B16): a bucket failure leaves the student for tomorrow.
      if (row.photo_path) {
        try {
          await this.storage.remove([row.photo_path]);
        } catch {
          photoErrors += 1;
          continue;
        }
      }
      if (await this.students.anonymize(row.id, cut)) students += 1;
    }
    let guardians = 0;
    for (const id of await dueGuardians(this.prisma.client, cut, batch * 4)) {
      if (await this.guardians.anonymize(id, cut)) guardians += 1;
    }
    const payments = await this.clearPayers(cut, batch * 5);
    const remaining = await this.countDueStudents(cut);
    if (photoErrors > 0) this.logger.warn(`retention: ${photoErrors} photo object(s) not deleted`);
    if (students + guardians + payments > 0) {
      this.logger.log(
        `retention: ${students} student(s), ${guardians} guardian(s), ${payments} payer(s)`,
      );
    }
    return {
      dryRun: false,
      today: cut.today,
      noticed,
      noticeMessages: messages,
      students,
      guardians,
      payments,
      photoErrors,
      remaining,
    };
  }

  /** Counts of what a run would do now; changes nothing and sends nothing. */
  private async preview(cut: Cutoffs): Promise<PurgeRunResultDto> {
    const db = this.prisma.client;
    const due = await this.countDueStudents(cut);
    // Guardians left without kept children once the due students are anonymized.
    const g = await db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM guardians g
       WHERE g.anonymized_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM student_guardians sg JOIN students s ON s.id = sg.student_id
            WHERE sg.guardian_id = g.id AND s.anonymized_at IS NULL
              AND s.id NOT IN (SELECT id FROM students WHERE ${dueStudentsWhere(cut)}))
         AND (EXISTS (SELECT 1 FROM student_guardians sg WHERE sg.guardian_id = g.id)
              OR g.deleted_at < ${cut.leftBefore}::timestamptz)`;
    const p = await db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM payments p WHERE ${duePaymentsWhere(cut)}`;
    return {
      dryRun: true,
      today: cut.today,
      noticed: await this.notices.pending(cut),
      noticeMessages: 0,
      students: due,
      guardians: g[0]?.n ?? 0,
      payments: p[0]?.n ?? 0,
      photoErrors: 0,
      remaining: Math.max(0, due - RETENTION_POLICY.batchSize),
    };
  }

  private async countDueStudents(cut: Cutoffs): Promise<number> {
    const rows = await this.prisma.client.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM students WHERE ${dueStudentsWhere(cut)}`;
    return rows[0]?.n ?? 0;
  }

  /** The tax period is over: the payer snapshot goes (amounts, dates and receipt stay). */
  private clearPayers(cut: Cutoffs, limit: number): Promise<number> {
    return this.prisma.client.$transaction(async (tx) => {
      const cleared = await tx.$executeRaw`
        WITH due AS (
          SELECT p.id FROM payments p WHERE ${duePaymentsWhere(cut)}
           ORDER BY p.paid_at, p.id LIMIT ${limit} FOR UPDATE OF p)
        UPDATE payments SET payer_snapshot = NULL, notes = NULL,
               payer_cleared_at = ${cut.now}::timestamptz, updated_at = ${cut.now}::timestamptz
          FROM due WHERE payments.id = due.id`;
      if (cleared > 0) {
        await this.audit.record(tx, SYSTEM, {
          action: 'ANONYMIZE',
          entity: 'payment',
          after: { reason: 'retention: tax period over', payersCleared: cleared },
        });
      }
      return cleared;
    });
  }
}
