import type { Prisma } from '@alq/database';
import type { GuardianCreateData, StudentGuardianData } from '@alq/shared';
import { HttpStatus } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import { AppException } from '../../common/errors/app.exception.js';
import { revokeSessions } from '../users/users.db.js';
import { guardianVisibleWhere, studentVisibleWhere } from './people-scope.js';

export type Tx = Prisma.TransactionClient;

export const studentNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Student not found.' });
export const guardianNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'Guardian not found.' });

/** B19: an anonymized student or guardian is gone for good (the database refuses it too). */
export const personAnonymized = () =>
  new AppException(HttpStatus.CONFLICT, 'PERSON_ANONYMIZED', {
    detail: 'The personal data was anonymized at the end of the retention period.',
  });

type State = 'live' | 'deleted';

/**
 * Locks the student row (FOR UPDATE) and checks it is visible to the caller and in the
 * expected state; 404 otherwise (out of scope and missing look the same).
 */
export async function lockStudent(
  tx: Tx,
  ctx: AccessContext,
  id: string,
  state: State = 'live',
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM students WHERE id = ${id}::uuid FOR UPDATE`;
  const row = await tx.student.findFirst({
    // AND: the scope filter may constrain `id` too and must not replace it.
    where: {
      AND: [{ id }, studentVisibleWhere(ctx)],
      deletedAt: state === 'live' ? null : { not: null },
    },
    select: { id: true },
  });
  if (!row) throw studentNotFound();
}

export async function lockGuardian(
  tx: Tx,
  ctx: AccessContext,
  id: string,
  state: State = 'live',
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM guardians WHERE id = ${id}::uuid FOR UPDATE`;
  const row = await tx.guardian.findFirst({
    where: {
      AND: [{ id }, guardianVisibleWhere(ctx)],
      deletedAt: state === 'live' ? null : { not: null },
    },
    select: { id: true },
  });
  if (!row) throw guardianNotFound();
}

/** The site exists, is not deleted and is ACTIVE (FOR SHARE: not deleted meanwhile). */
export async function assertActiveSite(tx: Tx, siteId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ status: string }[]>`
    SELECT status::text AS status FROM sites
    WHERE id = ${siteId}::uuid AND deleted_at IS NULL FOR SHARE`;
  if (rows[0]?.status !== 'ACTIVE') {
    throw new AppException(HttpStatus.CONFLICT, 'SITE_NOT_ACTIVE', {
      detail: 'The site does not exist or is not active.',
    });
  }
}

export function guardianExists(path: string): AppException {
  return new AppException(HttpStatus.CONFLICT, 'GUARDIAN_ALREADY_EXISTS', {
    detail: 'A guardian with this document already exists: link them as an existing guardian.',
    errors: [{ path, message: 'is already registered' }],
  });
}

export function newGuardianData(g: GuardianCreateData, now: Date): Prisma.GuardianCreateInput {
  return {
    firstName: g.firstName,
    lastName: g.lastName,
    documentType: g.documentType,
    documentNumber: g.documentNumber,
    phone: g.phone,
    email: g.email,
    address: g.address ?? null,
    notifyByEmail: g.notifyByEmail,
    dataConsentAt: now,
    imageConsentAt: g.imageConsent ? now : null,
  };
}

export interface ResolvedGuardian {
  id: string;
  created: boolean;
}

/**
 * Guardian for a link: an EXISTING live guardian found by document (404 GUARDIAN_NOT_FOUND),
 * or a NEW one (409 GUARDIAN_ALREADY_EXISTS when the document is taken, even by a deleted one).
 */
export async function resolveGuardian(
  tx: Tx,
  input: StudentGuardianData,
  path: string,
  now: Date,
): Promise<ResolvedGuardian> {
  if (input.mode === 'existing') {
    const found = await tx.guardian.findFirst({
      where: {
        documentType: input.documentType,
        documentNumber: input.documentNumber,
        deletedAt: null,
      },
      select: { id: true },
    });
    if (!found) {
      throw new AppException(HttpStatus.NOT_FOUND, 'GUARDIAN_NOT_FOUND', {
        detail: 'No guardian is registered with this document.',
        errors: [{ path: `${path}.documentNumber`, message: 'is not registered' }],
      });
    }
    return { id: found.id, created: false };
  }
  const g = input.guardian;
  const taken = await tx.guardian.findFirst({
    where: { documentType: g.documentType, documentNumber: g.documentNumber },
    select: { id: true },
  });
  if (taken) throw guardianExists(`${path}.guardian.documentNumber`);
  const row = await tx.guardian.create({ data: newGuardianData(g, now), select: { id: true } });
  return { id: row.id, created: true };
}

export interface DroppedPhoto {
  studentId: string;
  siteId: string;
  key: string;
}

/**
 * Ley 29733: a photo needs the image consent of at least one live guardian. Clears the photo
 * of every given student left without it; the caller audits and deletes the objects after
 * commit. Student rows are locked first so a concurrent upload cannot slip in.
 */
export async function dropPhotosWithoutConsent(
  tx: Tx,
  studentIds: readonly string[],
): Promise<DroppedPhoto[]> {
  if (studentIds.length === 0) return [];
  await tx.$queryRaw`SELECT id FROM students WHERE id = ANY(${[...studentIds]}::uuid[]) FOR UPDATE`;
  const rows = await tx.student.findMany({
    where: {
      id: { in: [...studentIds] },
      photoPath: { not: null },
      guardians: { none: { guardian: { deletedAt: null, imageConsentAt: { not: null } } } },
    },
    select: { id: true, siteId: true, photoPath: true },
  });
  if (rows.length === 0) return [];
  await tx.student.updateMany({
    where: { id: { in: rows.map((r) => r.id) } },
    data: { photoPath: null },
  });
  return rows.map((r) => ({ studentId: r.id, siteId: r.siteId, key: r.photoPath ?? '' }));
}

/** True when at least one live guardian of the student gave the image consent. */
export async function hasImageConsent(tx: Tx, studentId: string): Promise<boolean> {
  const n = await tx.studentGuardian.count({
    where: { studentId, guardian: { deletedAt: null, imageConsentAt: { not: null } } },
  });
  return n > 0;
}

/** Person deleted → its portal account is switched off and every session revoked. */
export async function deactivateAccount(
  tx: Tx,
  userId: string | null,
  now: Date,
): Promise<{ accountDeactivated: boolean; sessionsRevoked: number }> {
  if (!userId) return { accountDeactivated: false, sessionsRevoked: 0 };
  await tx.user.update({ where: { id: userId }, data: { status: 'INACTIVE' } });
  return { accountDeactivated: true, sessionsRevoked: await revokeSessions(tx, userId, now) };
}

/** 409 USER_ALREADY_EXISTS when another user already logs in (or is reachable) with `login`. */
export async function assertLoginFree(tx: Tx, login: string, exceptUserId?: string | null) {
  const taken = await tx.user.findFirst({
    where: {
      ...(exceptUserId ? { id: { not: exceptUserId } } : {}),
      OR: [{ username: login }, { email: login }],
    },
    select: { id: true },
  });
  if (taken) {
    throw new AppException(HttpStatus.CONFLICT, 'USER_ALREADY_EXISTS', {
      detail: 'Another account already uses this login.',
    });
  }
}
