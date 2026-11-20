import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { type ObjectStorage, PHOTO_STORAGE } from '../../infra/storage/object-storage.js';
import { AuditService } from '../audit/audit.service.js';

/** Rows handled per run; the daily maintenance job picks up the rest the next day. */
export const PHOTO_PURGE_BATCH = 200;

const SYSTEM = { userId: null, role: null } as const;

/**
 * B16 · Ley 29733 (minimisation): a deleted student keeps no photo. Objects are removed from
 * the bucket FIRST and the reference is cleared after, so a bucket failure never leaves an
 * object nobody can find; the next run retries (deleting a missing key is not an error).
 * Called after a student is deleted and by the daily maintenance job.
 */
@Injectable()
export class DeletedPhotoPurger {
  private readonly logger = new Logger(DeletedPhotoPurger.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(PHOTO_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  /**
   * Removes the photos of deleted students (only `studentIds` when given). Returns how many
   * references were cleared. Bucket failures are logged and retried later; database errors
   * are thrown.
   */
  async purge(studentIds?: readonly string[], limit = PHOTO_PURGE_BATCH): Promise<number> {
    if (studentIds?.length === 0) return 0;
    const rows = await this.prisma.client.student.findMany({
      where: {
        deletedAt: { not: null },
        photoPath: { not: null },
        ...(studentIds ? { id: { in: [...studentIds] } } : {}),
      },
      orderBy: { deletedAt: 'asc' },
      take: limit,
      select: { id: true, siteId: true, photoPath: true },
    });
    const found = rows.flatMap((r) => (r.photoPath ? [{ ...r, key: r.photoPath }] : []));
    if (found.length === 0) return 0;
    try {
      await this.storage.remove(found.map((r) => r.key));
    } catch {
      // No keys or ids in the log (personal data of minors).
      this.logger.warn(`could not delete ${found.length} photo object(s)`);
      return 0;
    }
    return this.prisma.client.$transaction(async (tx) => {
      let cleared = 0;
      for (const row of found) {
        // Only the key we deleted: a photo uploaded meanwhile (restored student) is kept. No
        // `deletedAt` check on purpose: if the student was restored meanwhile, the object is
        // gone anyway and the reference must not point at it.
        const { count } = await tx.student.updateMany({
          where: { id: row.id, photoPath: row.key },
          data: { photoPath: null },
        });
        if (count === 0) continue;
        cleared += 1;
        await this.audit.record(tx, SYSTEM, {
          action: 'UPDATE',
          entity: 'student',
          entityId: row.id,
          siteId: row.siteId,
          before: { photo: 'set' },
          after: { photo: 'removed: student deleted' },
        });
      }
      return cleared;
    });
  }
}
