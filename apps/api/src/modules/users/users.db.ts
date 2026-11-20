import type { Prisma } from '@alq/database';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';
import { invalidSites, SYSTEM_ADMIN_LOCK_KEY } from './user-rules.js';
import { USER_SELECT, type UserRow } from './users.mapper.js';

type Tx = Prisma.TransactionClient;

export function userNotFound(): AppException {
  return new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'User not found.' });
}

/**
 * Serializes every operation that could remove an active SYSTEM_ADMIN (demote, deactivate,
 * delete), so two concurrent requests cannot both pass the "not the last one" check.
 * Released automatically at the end of the transaction.
 */
export async function lockSystemAdmins(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SYSTEM_ADMIN_LOCK_KEY}::bigint)`;
}

export function countActiveSystemAdmins(tx: Tx): Promise<number> {
  return tx.user.count({ where: { role: 'SYSTEM_ADMIN', status: 'ACTIVE', deletedAt: null } });
}

/** Locks the user row for the rest of the transaction and loads it (any state). */
export async function lockUser(tx: Tx, id: string): Promise<UserRow> {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`;
  if (locked.length === 0) throw userNotFound();
  return tx.user.findUniqueOrThrow({ where: { id }, select: USER_SELECT });
}

/** Every id must be an existing, non-deleted site (FOR SHARE: not deleted meanwhile). */
export async function assertUsableSites(tx: Tx, siteIds: readonly string[]): Promise<void> {
  if (siteIds.length === 0) return;
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM sites
    WHERE id = ANY(${[...siteIds]}::uuid[]) AND deleted_at IS NULL
    FOR SHARE`;
  if (rows.length !== siteIds.length) {
    throw invalidSites('Every site must exist and not be deleted.');
  }
}

/** Revokes every live session of the user; returns how many. */
export async function revokeSessions(tx: Tx, userId: string, now: Date): Promise<number> {
  const result = await tx.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: now },
  });
  return result.count;
}
