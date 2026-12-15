import { currentAcademyScope } from '@alq/database';
import {
  LEGAL_PARAMS,
  type LicenseHistoryItemDto,
  PRICES_INCLUDE_IGV,
  type SubscriptionDetailDto,
  salesContact,
} from '@alq/shared';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { academyName } from '../../infra/prisma/academy-name.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { PlanCatalogService } from './plan-catalog.service.js';
import { SubscriptionService } from './subscription.service.js';

const day = (d: Date) => d.toISOString().slice(0, 10);

/** `GET /subscription` ("Mi plan"): status, license history without tokens, catalog, contact. */
@Injectable()
export class SubscriptionDetailService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscription: SubscriptionService,
    private readonly catalog: PlanCatalogService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async detail(): Promise<SubscriptionDetailDto> {
    const rows = await this.prisma.client.subscriptionLicense.findMany({
      orderBy: [{ issuedAt: 'desc' }, { activatedAt: 'desc' }],
      take: 100,
      select: {
        id: true,
        licenseId: true,
        plan: true,
        studentLimit: true,
        period: true,
        startsAt: true,
        paidUntil: true,
        graceDays: true,
        issuedAt: true,
        activatedAt: true,
        activatedBy: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    const licenses: LicenseHistoryItemDto[] = rows.map((r) => ({
      ...r,
      startsAt: day(r.startsAt),
      paidUntil: day(r.paidUntil),
      issuedAt: r.issuedAt.toISOString(),
      activatedAt: r.activatedAt.toISOString(),
    }));
    // B40: in a pool the academy is identified by its subdomain.
    const instanceId = currentAcademyScope()?.slug ?? this.config.INSTANCE_ID;
    return {
      status: await this.subscription.status(),
      instanceId,
      licenses,
      catalog: this.catalog.entries(),
      scheduledPrices: this.catalog.scheduled(),
      catalogVersion: this.catalog.version(),
      pricesIncludeIgv: PRICES_INCLUDE_IGV,
      salesContact: salesContact(
        this.config.SALES_CONTACT_WHATSAPP ?? null,
        this.config.SALES_CONTACT_EMAIL ?? null,
        academyName(this.config),
        instanceId,
      ),
      provider: { legalName: LEGAL_PARAMS.provider.legalName, ruc: LEGAL_PARAMS.provider.ruc },
    };
  }
}
