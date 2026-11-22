import { Prisma } from '@alq/database';
import {
  type ImportBatchDto,
  type ImportBatchSummaryDto,
  type ImportCommitQuery,
  type ImportListQuery,
  type ImportPreviewDto,
  type ImportPreviewQuery,
  type ImportSummary,
  limaClock,
  type Page,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { Tx } from '../people/people.db.js';
import { PlanLimitService, type PlanSlots } from '../subscription/plan-limit.service.js';
import { applyPlan } from './import-apply.js';
import { buildPlan, documentsOf } from './import-build.js';
import { parseFile } from './import-file.js';
import { loadSnapshot } from './import-snapshot.js';
import { hasWork, type ImportPlan, sortedIssues, summarize, toPreview } from './import-summary.js';

/** Only one load at a time (transaction-scoped advisory lock). */
const IMPORT_LOCK = 'alq:import';
/** A load writes hundreds of rows in ONE transaction: everything or nothing. */
const LOAD_TX = { timeout: 300_000, maxWait: 15_000 } as const;

const BATCH_SELECT = {
  id: true,
  fileName: true,
  sha256: true,
  createdAt: true,
  summary: true,
  createdBy: { select: { id: true, firstName: true, lastName: true } },
} as const;
type BatchRow = Prisma.ImportBatchGetPayload<{ select: typeof BATCH_SELECT }>;

interface StoredSummary {
  counts: ImportSummary;
  skipped: ImportBatchDto['skipped'];
}

function toBatchDto(row: BatchRow): ImportBatchDto {
  const stored = row.summary as unknown as StoredSummary;
  return {
    id: row.id,
    fileName: row.fileName,
    sha256: row.sha256,
    createdAt: row.createdAt.toISOString(),
    createdBy: row.createdBy,
    summary: stored.counts,
    skipped: stored.skipped,
  };
}

/**
 * B15 · bulk load of the client's Excel (decision 28, SYSTEM_ADMIN only). The preview never
 * writes; the load parses the file again (the preview is never trusted), re-plans inside the
 * transaction after the lock and writes everything or nothing.
 */
@Injectable()
export class ImportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly limit: PlanLimitService,
  ) {}

  private async plan(
    tx: Tx,
    bytes: Uint8Array,
    today: string,
    lockGroups = false,
  ): Promise<ImportPlan> {
    const file = parseFile(bytes);
    const snap = await loadSnapshot(tx, documentsOf(file), { lockGroups });
    return buildPlan(file, snap, today);
  }

  async preview(bytes: Uint8Array, query: ImportPreviewQuery): Promise<ImportPreviewDto> {
    const today = limaClock(this.clock.now()).date;
    const [plan, planSlots] = await this.prisma.client.$transaction(
      async (tx): Promise<[ImportPlan, PlanSlots]> => [
        await this.plan(tx, bytes, today),
        await this.limit.slots(tx), // B17: free slots of the plan, shown before confirming
      ],
    );
    return { ...toPreview(plan, query.fileName), planSlots };
  }

  async load(
    ctx: AccessContext,
    bytes: Uint8Array,
    query: ImportCommitQuery,
    meta: RequestMeta,
  ): Promise<ImportBatchDto> {
    const now = this.clock.now();
    const today = limaClock(now).date;
    try {
      return await this.prisma.client.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${IMPORT_LOCK}))`;
        const plan = await this.plan(tx, bytes, today, true);
        if (plan.file.sha256 !== query.sha256) {
          throw new AppException(HttpStatus.CONFLICT, 'IMPORT_PREVIEW_MISMATCH', {
            detail: 'The file is not the one of the preview: preview it again.',
          });
        }
        if (await tx.importBatch.findUnique({ where: { sha256: plan.file.sha256 } })) {
          throw alreadyApplied();
        }
        if (!hasWork(plan)) {
          throw new AppException(HttpStatus.CONFLICT, 'IMPORT_NOTHING_TO_LOAD', {
            detail: 'Nothing new to load: every row has an error or is already in the system.',
          });
        }
        // B17: the whole load is rejected when the new students do not fit in the plan.
        await this.limit.assertRoom(tx, plan.students.length);
        const sites = await tx.site.findMany({
          where: { id: { in: [...new Set(plan.students.map((st) => st.siteId))] } },
          select: { id: true, dueSoonReminderDays: true },
        });
        const created = await applyPlan(tx, plan, {
          userId: ctx.userId,
          now,
          today,
          reminderDays: new Map(sites.map((st) => [st.id, st.dueSoonReminderDays])),
        });
        const counts = summarize(plan);
        const skipped = sortedIssues(plan.file.log.list).filter((i) => i.level === 'error');
        const batch = await tx.importBatch.create({
          data: {
            fileName: query.fileName,
            sha256: plan.file.sha256,
            createdById: ctx.userId,
            summary: { counts, skipped, created } as unknown as Prisma.InputJsonValue,
          },
          select: BATCH_SELECT,
        });
        await this.audit.record(
          tx,
          { userId: ctx.userId, role: ctx.role },
          {
            action: 'IMPORT',
            entity: 'import_batch',
            entityId: batch.id,
            // Ids and counts only: names and documents stay in the file.
            after: { counts, skippedRows: skipped.length, created },
          },
          meta,
        );
        return toBatchDto(batch);
      }, LOAD_TX);
    } catch (error) {
      // Loads are serialized by the advisory lock, so the same file never races itself: a unique
      // violation here is a student or guardian registered by hand meanwhile (B15-B BIZ-02).
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppException(HttpStatus.CONFLICT, 'CONFLICT', {
          detail: 'Someone registered one of these people during the load: preview the file again.',
        });
      }
      throw error;
    }
  }

  async list(query: ImportListQuery): Promise<Page<ImportBatchSummaryDto>> {
    const db = this.prisma.client;
    const [total, rows] = await db.$transaction([
      db.importBatch.count(),
      db.importBatch.findMany({
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: BATCH_SELECT,
      }),
    ]);
    const items = rows.map((r) => {
      const { skipped: _, ...dto } = toBatchDto(r);
      return dto;
    });
    return { items, page: query.page, pageSize: query.pageSize, total };
  }

  async findOne(id: string): Promise<ImportBatchDto> {
    const row = await this.prisma.client.importBatch.findUnique({
      where: { id },
      select: BATCH_SELECT,
    });
    if (!row)
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Load not found.' });
    return toBatchDto(row);
  }
}

function alreadyApplied(): AppException {
  return new AppException(HttpStatus.CONFLICT, 'IMPORT_ALREADY_APPLIED', {
    detail: 'This same file was already loaded.',
  });
}
