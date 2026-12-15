import { currentAcademyId, type Prisma } from '@alq/database';
import {
  type AcademyProfileDto,
  type AcademyProfileInput,
  maskDocument,
  RECEIPT_BY_CUSTOMER_TYPE,
} from '@alq/shared';
import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { auditDiff } from '../people/people.mapper.js';
import { SubscriptionService } from './subscription.service.js';

const SELECT = {
  customerType: true,
  legalName: true,
  documentType: true,
  documentNumber: true,
  address: true,
  representativeName: true,
  representativeDocumentType: true,
  representativeDocumentNumber: true,
  email: true,
  phone: true,
  updatedAt: true,
  updatedBy: { select: { id: true, firstName: true, lastName: true } },
} as const;
type Row = Prisma.AcademyProfileGetPayload<{ select: typeof SELECT }>;

/**
 * `full` = the SYSTEM_ADMIN who manages the profile. The read-only GENERAL_ADMIN gets the
 * document numbers masked (audit F22-A, A1: the owner's DNI / RUC is personal data).
 */
function toDto(row: Row, full: boolean): AcademyProfileDto {
  const { updatedAt, representativeDocumentType, ...rest } = row;
  const mask = (value: string | null) => (value === null || full ? value : maskDocument(value));
  return {
    ...rest,
    documentNumber: full ? rest.documentNumber : maskDocument(rest.documentNumber),
    representativeDocumentNumber: mask(rest.representativeDocumentNumber),
    representativeDocumentType:
      representativeDocumentType === 'RUC' ? null : representativeDocumentType,
    receipt: RECEIPT_BY_CUSTOMER_TYPE[row.customerType],
    updatedAt: updatedAt.toISOString(),
  };
}

/** Audited fields (document numbers are masked by the audit service). */
function snapshot(row: Row | null): Record<string, unknown> {
  if (!row) return {};
  const { updatedAt: _u, updatedBy: _b, ...data } = row;
  return data;
}

/** "Datos de facturación y contrato" (decision 37–38): SYSTEM_ADMIN edits, audited. */
@Injectable()
export class AcademyProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly subscription: SubscriptionService,
  ) {}

  async get(full: boolean): Promise<{ profile: AcademyProfileDto | null }> {
    const db = this.prisma.client;
    const row = await db.academyProfile.findUnique({
      where: { academyId: await currentAcademyId(db) },
      select: SELECT,
    });
    return { profile: row ? toDto(row, full) : null };
  }

  async put(
    ctx: AccessContext,
    input: AcademyProfileInput,
    meta: RequestMeta,
  ): Promise<{ profile: AcademyProfileDto }> {
    const company = input.customerType === 'COMPANY';
    const data = {
      customerType: input.customerType,
      legalName: input.legalName,
      documentType: input.documentType,
      documentNumber: input.documentNumber,
      address: input.address,
      representativeName: company ? (input.representativeName ?? null) : null,
      representativeDocumentType: company ? (input.representativeDocumentType ?? null) : null,
      representativeDocumentNumber: company ? (input.representativeDocumentNumber ?? null) : null,
      email: input.email.toLowerCase(),
      phone: input.phone,
      updatedById: ctx.userId,
    };
    const row = await this.prisma.client.$transaction(async (tx) => {
      const academyId = await currentAcademyId(tx);
      const before = await tx.academyProfile.findUnique({ where: { academyId }, select: SELECT });
      const saved = await tx.academyProfile.upsert({
        where: { academyId },
        create: { academyId, ...data },
        update: data,
        select: SELECT,
      });
      const diff = auditDiff(snapshot(before), snapshot(saved));
      if (Object.keys(diff.after).length > 0) {
        await this.audit.record(
          tx,
          { userId: ctx.userId, role: ctx.role },
          {
            action: before ? 'UPDATE' : 'CREATE',
            entity: 'academy_profile',
            entityId: academyId,
            before: before ? diff.before : null,
            after: diff.after,
          },
          meta,
        );
      }
      return saved;
    });
    await this.subscription.invalidate();
    return { profile: toDto(row, true) };
  }
}
