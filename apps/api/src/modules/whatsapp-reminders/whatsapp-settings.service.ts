import { currentAcademyId } from '@alq/database';
import {
  DEFAULT_WHATSAPP_TEMPLATE,
  type WhatsappSettingsDto,
  type WhatsappSettingsInput,
} from '@alq/shared';
import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { Clock } from '../../infra/clock/clock.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { Tx } from '../people/people.db.js';

interface SettingsRow {
  template: string | null;
  paymentMethods: string;
  updatedAt: Date | null;
}

const SELECT = { template: true, paymentMethods: true, updatedAt: true } as const;

function toDto(row: SettingsRow | null): WhatsappSettingsDto {
  return {
    template: row?.template ?? DEFAULT_WHATSAPP_TEMPLATE,
    paymentMethods: row?.paymentMethods ?? '',
    isDefault: !row?.template,
    updatedAt: row?.updatedAt?.toISOString() ?? null,
  };
}

/**
 * B37 · the academy's WhatsApp reminder template (singleton `whatsapp_settings`, id = 1). The
 * row is created by the migration; a database rebuilt without it (demo reset) reads as the
 * default and is created again on the first save.
 */
@Injectable()
export class WhatsappSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  async get(db: Tx | PrismaService['client'] = this.prisma.client): Promise<WhatsappSettingsDto> {
    const academyId = await currentAcademyId(db);
    return toDto(await db.whatsappSettings.findUnique({ where: { academyId }, select: SELECT }));
  }

  async save(
    ctx: AccessContext,
    input: WhatsappSettingsInput,
    meta: RequestMeta,
  ): Promise<WhatsappSettingsDto> {
    return this.prisma.client.$transaction(async (tx) => {
      const academyId = await currentAcademyId(tx);
      const before = await tx.whatsappSettings.findUnique({ where: { academyId }, select: SELECT });
      const data = {
        template: input.template,
        paymentMethods: input.paymentMethods,
        updatedAt: this.clock.now(),
        updatedById: ctx.userId,
      };
      const after = await tx.whatsappSettings.upsert({
        where: { academyId },
        create: { academyId, ...data },
        update: data,
        select: SELECT,
      });
      await this.audit.record(
        tx,
        { userId: ctx.userId, role: ctx.role },
        {
          action: 'UPDATE',
          entity: 'whatsapp_settings',
          entityId: academyId,
          // Academy texts (template, its own payment accounts): no family data.
          before: {
            template: before?.template ?? null,
            paymentMethods: before?.paymentMethods ?? '',
          },
          after: { template: after.template, paymentMethods: after.paymentMethods },
        },
        meta,
      );
      return toDto(after);
    });
  }
}
