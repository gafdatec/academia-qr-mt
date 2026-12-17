import type { Prisma } from '@alq/database';
import { type AcademyProfileInput, AUTH_POLICY } from '@alq/shared';
import { Injectable } from '@nestjs/common';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AcademyDirectory } from '../../infra/prisma/academy-directory.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { newOpaqueToken } from '../auth/opaque-token.js';
import { RESET_PAGE_PATH } from '../auth/password.service.js';
import { PasswordHasher } from '../auth/password-hasher.js';

type Tx = Prisma.TransactionClient;

export interface NewAcademy {
  slug: string;
  admin: { fullName: string; email: string };
  profile: AcademyProfileInput;
  /** For the audit log of the academy: what it is and where it came from. */
  origin: Record<string, unknown>;
  /** Life of the link to choose the password (default: the one of "forgot my password"). */
  linkMinutes?: number;
}

/** F41 · rows of an academy that was just created: its administrator and its legal profile. */
@Injectable()
export class TrialAcademyWriter {
  constructor(
    private readonly prisma: PrismaService,
    private readonly directory: AcademyDirectory,
    private readonly hasher: PasswordHasher,
    private readonly audit: AuditService,
  ) {}

  /**
   * One transaction in the scope of `academyId`, which does not exist until the transaction
   * creates it: RLS already only lets it write rows of that academy, and nothing is left if it
   * fails (the link can be opened again).
   */
  inNewAcademy<T>(academyId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.directory.run({ id: academyId, slug: '', name: '' }, () =>
      this.prisma.client.$transaction((tx) => fn(tx as unknown as Tx), { timeout: 15_000 }),
    );
  }

  /** Returns the one-use token to choose the password (nobody knows the initial one). */
  async fill(
    tx: Tx,
    academyId: string,
    { slug, admin, profile, origin, linkMinutes }: NewAcademy,
    meta: RequestMeta,
  ): Promise<string> {
    const user = await tx.user.create({
      data: {
        username: admin.email,
        email: admin.email,
        passwordHash: await this.hasher.hash(newOpaqueToken().token),
        role: 'SYSTEM_ADMIN',
        mustChangePassword: true,
        ...splitName(admin.fullName),
      },
      select: { id: true, role: true },
    });
    const company = profile.customerType === 'COMPANY';
    await tx.academyProfile.create({
      data: {
        academyId,
        customerType: profile.customerType,
        legalName: profile.legalName,
        documentType: profile.documentType,
        documentNumber: profile.documentNumber,
        address: profile.address,
        representativeName: company ? profile.representativeName : null,
        representativeDocumentType: company ? profile.representativeDocumentType : null,
        representativeDocumentNumber: company ? profile.representativeDocumentNumber : null,
        email: profile.email.toLowerCase(),
        phone: profile.phone,
        updatedById: user.id,
      },
    });
    const token = await this.passwordToken(tx, user.id, linkMinutes);
    await this.audit.record(
      tx,
      { userId: user.id, role: user.role },
      {
        action: 'CREATE',
        entity: 'academy',
        entityId: academyId,
        after: { slug, ...origin },
      },
      meta,
    );
    return token;
  }

  async passwordToken(
    tx: Tx,
    userId: string,
    minutes: number = AUTH_POLICY.passwordResetTtlMinutes,
  ): Promise<string> {
    const { token, hash } = newOpaqueToken();
    await tx.passwordResetToken.create({
      data: { userId, tokenHash: hash, expiresAt: new Date(Date.now() + minutes * 60_000) },
    });
    return token;
  }

  passwordUrl(academyUrl: string, token: string): string {
    const url = new URL(RESET_PAGE_PATH, academyUrl);
    url.searchParams.set('token', token);
    return url.toString();
  }
}

/** "Ana María Ríos Paz" → Ana María · Ríos Paz; "Ana Ríos" → Ana · Ríos. */
export function splitName(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().split(/\s+/);
  const last = parts.length >= 4 ? 2 : parts.length >= 2 ? Math.max(1, parts.length - 1) : 0;
  const firstName = parts.slice(0, parts.length - last).join(' ');
  return {
    firstName: firstName.slice(0, 80),
    lastName: (parts.slice(parts.length - last).join(' ') || firstName).slice(0, 80),
  };
}
