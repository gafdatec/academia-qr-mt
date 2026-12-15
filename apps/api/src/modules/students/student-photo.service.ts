import { randomUUID } from 'node:crypto';
import { PHOTO_CONTENT_TYPES, type PhotoContentType, type PhotoUrlResponse } from '@alq/shared';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { detectImageType, EXTENSION_BY_TYPE } from '../../infra/storage/image.js';
import {
  academyObjectKey,
  type ObjectStorage,
  PHOTO_STORAGE,
} from '../../infra/storage/object-storage.js';
import { AuditService } from '../audit/audit.service.js';
import { hasImageConsent, lockStudent, studentNotFound, type Tx } from '../people/people.db.js';
import { studentVisibleWhere } from '../people/people-scope.js';

const invalidImage = (detail: string) =>
  new AppException(HttpStatus.BAD_REQUEST, 'INVALID_IMAGE', { detail });

/**
 * Student photo in the PRIVATE bucket (`academies/<academy>/students/<id>/<uuid>.<ext>`, B41). Upload needs the image
 * consent of a live guardian; reads are short-lived signed URLs for whoever may see the
 * student (staff in scope, their guardians, the student).
 */
@Injectable()
export class StudentPhotoService {
  private readonly logger = new Logger(StudentPhotoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(PHOTO_STORAGE) private readonly storage: ObjectStorage,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async upload(
    ctx: AccessContext,
    id: string,
    declaredType: string | undefined,
    body: unknown,
    meta: RequestMeta,
  ): Promise<void> {
    const type = this.validate(declaredType, body);
    const bytes = body as Buffer;
    // Fail fast before touching the storage (the transaction checks again under lock).
    await this.prisma.client.$transaction((tx) => this.assertCanHavePhoto(tx, ctx, id));
    const key = academyObjectKey(`students/${id}/${randomUUID()}.${EXTENSION_BY_TYPE[type]}`);
    await this.storage.put(key, bytes, type);
    let previous: string | null;
    try {
      previous = await this.prisma.client.$transaction(async (tx) => {
        await this.assertCanHavePhoto(tx, ctx, id);
        const row = await tx.student.findUniqueOrThrow({
          where: { id },
          select: { photoPath: true, siteId: true },
        });
        await tx.student.update({ where: { id }, data: { photoPath: key } });
        await this.audit.record(
          tx,
          { userId: ctx.userId, role: ctx.role },
          {
            action: 'UPDATE',
            entity: 'student',
            entityId: id,
            siteId: row.siteId,
            before: { photo: row.photoPath ? 'set' : null },
            after: {
              photo: row.photoPath ? 'replaced' : 'added',
              contentType: type,
              bytes: bytes.length,
            },
          },
          meta,
        );
        return row.photoPath;
      });
    } catch (error) {
      await this.removeQuietly([key]);
      throw error;
    }
    if (previous) await this.removeQuietly([previous]);
  }

  async remove(ctx: AccessContext, id: string, meta: RequestMeta): Promise<void> {
    const key = await this.prisma.client.$transaction(async (tx) => {
      await lockStudent(tx, ctx, id);
      const row = await tx.student.findUniqueOrThrow({
        where: { id },
        select: { photoPath: true, siteId: true },
      });
      if (!row.photoPath) {
        throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'No photo.' });
      }
      await tx.student.update({ where: { id }, data: { photoPath: null } });
      await this.audit.record(
        tx,
        { userId: ctx.userId, role: ctx.role },
        {
          action: 'UPDATE',
          entity: 'student',
          entityId: id,
          siteId: row.siteId,
          before: { photo: 'set' },
          after: { photo: null },
        },
        meta,
      );
      return row.photoPath;
    });
    await this.removeQuietly([key]);
  }

  async signedUrl(ctx: AccessContext, id: string): Promise<PhotoUrlResponse> {
    const row = await this.prisma.client.student.findFirst({
      where: { AND: [{ id }, studentVisibleWhere(ctx)], deletedAt: null },
      select: { photoPath: true },
    });
    if (!row) throw studentNotFound();
    if (!row.photoPath) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', { detail: 'No photo.' });
    }
    const ttl = this.config.STORAGE_SIGNED_URL_TTL_SECONDS;
    const url = await this.storage.signedUrl(row.photoPath, ttl);
    return { url, expiresAt: new Date(Date.now() + ttl * 1000).toISOString() };
  }

  /** Declared type must be allowed AND match the real bytes (magic numbers). */
  private validate(declaredType: string | undefined, body: unknown): PhotoContentType {
    const declared = declaredType?.split(';')[0]?.trim().toLowerCase();
    if (!PHOTO_CONTENT_TYPES.includes(declared as PhotoContentType) || !Buffer.isBuffer(body)) {
      throw new AppException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, 'UNSUPPORTED_MEDIA_TYPE', {
        detail: `Send the image bytes with Content-Type ${PHOTO_CONTENT_TYPES.join(', ')}.`,
      });
    }
    if (body.length === 0) throw invalidImage('The image is empty.');
    const real = detectImageType(body);
    if (real !== declared)
      throw invalidImage('The file is not a valid image of the declared type.');
    return real;
  }

  private async assertCanHavePhoto(tx: Tx, ctx: AccessContext, id: string): Promise<void> {
    await lockStudent(tx, ctx, id);
    if (!(await hasImageConsent(tx, id))) {
      throw new AppException(HttpStatus.CONFLICT, 'CONSENT_REQUIRED', {
        detail: 'No guardian of this student gave the image consent.',
      });
    }
  }

  private async removeQuietly(keys: string[]): Promise<void> {
    try {
      await this.storage.remove(keys);
    } catch {
      this.logger.warn(`could not delete ${keys.length} photo object(s)`);
    }
  }
}
