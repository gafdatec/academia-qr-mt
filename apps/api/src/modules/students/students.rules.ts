import { OPEN_ENROLLMENT_STATUSES } from '@alq/shared';
import { HttpStatus } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import { AppException } from '../../common/errors/app.exception.js';
import type { Tx } from '../people/people.db.js';

export function invalidField(path: string, message: string): AppException {
  return new AppException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', {
    detail: 'The request contains invalid fields.',
    errors: [{ path, message }],
  });
}

export function studentExists(): AppException {
  return new AppException(HttpStatus.CONFLICT, 'STUDENT_ALREADY_EXISTS', {
    detail: 'A student with this document already exists.',
    errors: [{ path: 'documentNumber', message: 'is already registered' }],
  });
}

/**
 * Site a new student goes to: the body's `siteId`, else the active site (x-site-id or the only
 * site of a SITE_ADMIN). Body and header must agree when both are present.
 */
export function targetSiteOf(ctx: AccessContext, bodySiteId: string | undefined): string {
  if (bodySiteId && ctx.activeSiteId && bodySiteId !== ctx.activeSiteId) {
    throw new AppException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', {
      detail: 'siteId does not match the selected site.',
      errors: [{ path: 'siteId', message: 'does not match x-site-id' }],
    });
  }
  const siteId = bodySiteId ?? ctx.activeSiteId;
  if (!siteId) {
    throw new AppException(HttpStatus.BAD_REQUEST, 'SITE_REQUIRED', {
      detail: 'Select a site (x-site-id header) or send siteId.',
    });
  }
  return siteId;
}

/**
 * Moving, deleting or withdrawing a student with OPEN enrollments (ACTIVE or PAUSED) would
 * orphan them. Callers hold the student row lock (FOR UPDATE), like enrolling does.
 */
export async function assertNoActiveEnrollments(tx: Tx, studentId: string): Promise<void> {
  const active = await tx.enrollment.count({
    where: { studentId, status: { in: [...OPEN_ENROLLMENT_STATUSES] } },
  });
  if (active > 0) {
    throw new AppException(HttpStatus.CONFLICT, 'STUDENT_HAS_ACTIVE_ENROLLMENTS', {
      detail: 'End the open (active or paused) enrollments of this student first.',
      extensions: { activeEnrollments: active },
    });
  }
}
