'use client';

import { type AuditActionName, addDaysIso, type Page, type UserRole } from '@alq/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { queryKeys } from '@/lib/query-keys';

export const AUDIT_PAGE_SIZE = 25;

/** One row of `GET /audit-logs` (B4 `AuditService.list`). Snapshots are JSON, already sanitized. */
export interface AuditLogItem {
  id: string;
  createdAt: string;
  action: AuditActionName;
  entity: string;
  entityId: string | null;
  siteId: string | null;
  actorId: string | null;
  actorRole: UserRole | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  actor: { firstName: string; lastName: string } | null;
}

export interface AuditListParams {
  action: AuditActionName | 'ALL';
  /** snake_case entity (`student`, `payment`…) or 'ALL'. */
  entity: string;
  /** Exact record id ("Historial de este registro"), or null. */
  entityId: string | null;
  /** Exact actor ("Solo este usuario"), or null. */
  actorId: string | null;
  siteId: string | null;
  /** Lima dates `YYYY-MM-DD` (empty = no bound). */
  from: string;
  to: string;
  page: number;
  /** F19 · rows per page (25 / 50 / 100, API max 100); default AUDIT_PAGE_SIZE. */
  pageSize?: number;
}

const ENTITY = /^[a-z_]{2,40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Start of a Lima calendar day as an instant with offset (Lima is UTC−5 all year). */
function limaMidnight(date: string): string {
  return `${date}T00:00:00-05:00`;
}

/**
 * `GET /audit-logs` query string (B4 `AuditLogQuerySchema`). Administration data: never
 * `x-site-id`. "Hasta" includes the whole day (`to` = next Lima midnight, exclusive). Values that
 * the API would reject are dropped here, never sent.
 */
export function auditLogsPath(params: AuditListParams): string {
  const query = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize ?? AUDIT_PAGE_SIZE),
  });
  if (params.action !== 'ALL') query.set('action', params.action);
  if (params.entity !== 'ALL' && ENTITY.test(params.entity)) query.set('entity', params.entity);
  if (params.entityId && params.entityId.length <= 64) query.set('entityId', params.entityId);
  if (params.actorId && UUID.test(params.actorId)) query.set('actorId', params.actorId);
  if (params.siteId && UUID.test(params.siteId)) query.set('siteId', params.siteId);
  if (ISO.test(params.from)) query.set('from', limaMidnight(params.from));
  if (ISO.test(params.to)) query.set('to', limaMidnight(addDaysIso(params.to, 1)));
  return `/audit-logs?${query.toString()}`;
}

/** Audit trail, newest first. Only SYSTEM_ADMIN and GENERAL_ADMIN (`audit.read`). */
export function useAuditLogs(params: AuditListParams, enabled = true) {
  return useQuery({
    queryKey: queryKeys.audit.list(params),
    queryFn: ({ signal }) => apiFetch<Page<AuditLogItem>>(auditLogsPath(params), { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}
