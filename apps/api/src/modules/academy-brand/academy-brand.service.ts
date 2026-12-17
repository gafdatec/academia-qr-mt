import { createHash } from 'node:crypto';
import { currentAcademyScope, requireAcademyId } from '@alq/database';
import { type AcademyBrandDto, academyBrandOf, BRAND } from '@alq/shared';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { type ObjectStorage, PHOTO_STORAGE } from '../../infra/storage/object-storage.js';

export const LOGO_URL_SECONDS = 600;

/** Changes with the file: the browser keeps a logo until the academy has another one. */
export function logoVersion(path: string | null): string | null {
  return path ? createHash('sha256').update(path).digest('hex').slice(0, 8) : null;
}

@Injectable()
export class AcademyBrandService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(PHOTO_STORAGE) private readonly storage: ObjectStorage,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Pool: the row of `academies`. Dedicated: the brand of the build (the web uses its own copy). */
  async brand(): Promise<AcademyBrandDto> {
    if (this.config.TENANCY_MODE !== 'pool') {
      return { ...BRAND, slug: currentAcademyScope()?.slug ?? this.config.INSTANCE_ID };
    }
    const row = await this.prisma.client.academy.findUniqueOrThrow({
      where: { id: requireAcademyId() },
      select: {
        slug: true,
        name: true,
        shortName: true,
        initials: true,
        subtitle: true,
        primaryColor: true,
        province: true,
        sport: true,
        logoPath: true,
      },
    });
    return academyBrandOf(row, logoVersion(row.logoPath));
  }

  async logoUrl(): Promise<string> {
    const row = await this.prisma.client.academy.findUniqueOrThrow({
      where: { id: requireAcademyId() },
      select: { logoPath: true },
    });
    if (!row.logoPath) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', {
        detail: 'This academy has no logo.',
      });
    }
    return this.storage.signedUrl(row.logoPath, LOGO_URL_SECONDS);
  }
}
