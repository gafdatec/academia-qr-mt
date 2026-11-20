import type { Prisma } from '@alq/database';
import {
  type AuditActionName,
  type AuditLogQuery,
  maskDocument,
  type Page,
  type UserRole,
} from '@alq/shared';
import { Injectable, Logger } from '@nestjs/common';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

/** Anything with an `auditLog` delegate: the Prisma client or an interactive transaction. */
type AuditWriter = Pick<Prisma.TransactionClient, 'auditLog'>;

export interface AuditActor {
  userId: string | null;
  role: UserRole | null;
}

export interface AuditEntry {
  action: AuditActionName;
  /** snake_case entity name: user, session, device, student... */
  entity: string;
  entityId?: string | null;
  siteId?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}

const SECRET_KEY = /pass(word)?|token|hash|secret|cookie|authorization/i;
/** B14 (B8-03): identity documents are masked even when a caller forgot `maskSnapshot`. */
const DOCUMENT_KEY = /^(dni|documentNumber|[a-z]+(Dni|DocumentNumber))$/;
const MAX_DEPTH = 4;

/**
 * Removes secrets from audit snapshots (keys only; values of other keys are kept) and masks
 * identity document numbers (`*****678`; masking twice changes nothing).
 */
export function sanitizeSnapshot(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[truncated]';
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => sanitizeSnapshot(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (SECRET_KEY.test(key)) continue;
    if (DOCUMENT_KEY.test(key) && typeof v === 'string') {
      out[key] = maskDocument(v);
      continue;
    }
    out[key] = sanitizeSnapshot(v, depth + 1);
  }
  return out;
}

function json(value: Record<string, unknown> | null | undefined) {
  if (!value) return undefined;
  return sanitizeSnapshot(value) as Prisma.InputJsonValue;
}

/**
 * Append-only audit trail (`audit_logs`, protected by a DB trigger). Use `record(tx, …)` inside
 * the business transaction so the audit row commits or rolls back with the change.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(
    writer: AuditWriter,
    actor: AuditActor,
    entry: AuditEntry,
    meta: RequestMeta = { ip: null, userAgent: null },
  ): Promise<void> {
    await writer.auditLog.create({
      data: {
        actorId: actor.userId,
        actorRole: actor.role,
        siteId: entry.siteId ?? null,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        before: json(entry.before),
        after: json(entry.after),
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
    });
  }

  /** Outside a transaction (e.g. failed logins). Never fails the request: logs and continues. */
  async recordSafe(actor: AuditActor, entry: AuditEntry, meta?: RequestMeta): Promise<void> {
    try {
      await this.record(this.prisma.client, actor, entry, meta);
    } catch (error) {
      this.logger.error(
        `audit write failed (${entry.action} ${entry.entity})`,
        (error as Error).stack,
      );
    }
  }

  async list(query: AuditLogQuery) {
    const where: Prisma.AuditLogWhereInput = {
      action: query.action,
      entity: query.entity,
      entityId: query.entityId,
      actorId: query.actorId,
      siteId: query.siteId,
      createdAt:
        query.from || query.to
          ? {
              gte: query.from ? new Date(query.from) : undefined,
              lt: query.to ? new Date(query.to) : undefined,
            }
          : undefined,
    };
    const [total, items] = await this.prisma.client.$transaction([
      this.prisma.client.auditLog.count({ where }),
      this.prisma.client.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          createdAt: true,
          action: true,
          entity: true,
          entityId: true,
          siteId: true,
          actorId: true,
          actorRole: true,
          before: true,
          after: true,
          ip: true,
          actor: { select: { firstName: true, lastName: true } },
        },
      }),
    ]);
    return { items, page: query.page, pageSize: query.pageSize, total } satisfies Page<unknown>;
  }
}
