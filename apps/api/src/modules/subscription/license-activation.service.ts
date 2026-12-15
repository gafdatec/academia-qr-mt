import type { Prisma } from '@alq/database';
import type { LicenseActivateData, LicenseActivationResultDto, LicensePayload } from '@alq/shared';
import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { MailService } from '../../infra/mail/mail.service.js';
import { DeploymentAcademy } from '../../infra/prisma/deployment-academy.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { LegalAcceptancesWriter } from './legal-acceptances.writer.js';
import { LegalDocumentsService } from './legal-documents.service.js';
import { assertNotOutdated, assertSameCustomer, checkLicense } from './license-check.js';
import { currentLicense, SubscriptionService } from './subscription.service.js';

type Tx = Prisma.TransactionClient;
const LICENSE_LOCK = 'alq:license';

/** Audit snapshot of a license: never the token. Documents are masked by the audit service. */
function licenseAudit(p: LicensePayload, acceptances: string[]) {
  return {
    licenseId: p.licenseId,
    plan: p.plan,
    studentLimit: p.studentLimit,
    period: p.period,
    startsAt: p.startsAt,
    paidUntil: p.paidUntil,
    graceDays: p.graceDays,
    issuedAt: p.issuedAt,
    customerDocumentType: p.customerDocument.type,
    customerDocumentNumber: p.customerDocument.number,
    acceptances,
  };
}

const dbDate = (d: string) => new Date(`${d}T00:00:00Z`);

/**
 * Activates a license signed by GafdaTec (decision 36): pasted in "Mi plan" by the SYSTEM_ADMIN
 * together with the acceptance of the legal documents, or `LICENSE_TOKEN` at boot.
 */
@Injectable()
export class LicenseActivationService implements OnApplicationBootstrap {
  private readonly logger = new Logger(LicenseActivationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly subscription: SubscriptionService,
    private readonly legal: LegalDocumentsService,
    private readonly acceptances: LegalAcceptancesWriter,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly deployment: DeploymentAcademy,
  ) {}

  private keys() {
    // B40: no licenses in a pool (the Panel writes the plan in `academies`) → 503
    // LICENSE_NOT_CONFIGURED; otherwise one license could be applied to any academy.
    const pool = this.config.TENANCY_MODE === 'pool';
    return {
      publicKey: pool ? undefined : this.config.LICENSE_PUBLIC_KEY,
      instanceId: this.config.INSTANCE_ID,
    };
  }

  async activate(
    ctx: AccessContext,
    input: LicenseActivateData,
    meta: RequestMeta,
  ): Promise<LicenseActivationResultDto> {
    const payload = await checkLicense(input.token, this.keys());
    const result = await this.prisma.client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${LICENSE_LOCK}))`;
      const existing = await tx.subscriptionLicense.findUnique({
        where: { licenseId: payload.licenseId },
        select: { id: true },
      });
      if (!existing) assertNotOutdated(payload, (await currentLicense(tx))?.issuedAt ?? null);
      assertSameCustomer(payload, await this.legal.profile(tx));
      const prepared = await this.acceptances.prepare(tx, input.acceptances);
      const rowId = existing?.id ?? (await this.insert(tx, payload, input.token, ctx.userId));
      const ids = await this.acceptances.store(tx, ctx, meta, prepared, rowId);
      if (!existing || ids.length > 0) {
        await this.audit.record(
          tx,
          { userId: ctx.userId, role: ctx.role },
          {
            action: existing ? 'UPDATE' : 'CREATE',
            entity: 'subscription_license',
            entityId: rowId,
            after: licenseAudit(payload, ids),
          },
          meta,
        );
      }
      return { activated: !existing, acceptanceIds: ids };
    });
    await this.subscription.invalidate();
    this.mail.kick();
    return { ...result, status: await this.subscription.status() };
  }

  private async insert(tx: Tx, p: LicensePayload, token: string, by: string | null) {
    const row = await tx.subscriptionLicense.create({
      data: {
        licenseId: p.licenseId,
        instanceId: p.instanceId,
        academyName: p.academyName,
        plan: p.plan,
        studentLimit: p.studentLimit,
        period: p.period,
        startsAt: dbDate(p.startsAt),
        paidUntil: dbDate(p.paidUntil),
        graceDays: p.graceDays,
        issuedAt: new Date(p.issuedAt),
        customerDocumentType: p.customerDocument.type,
        customerDocumentNumber: p.customerDocument.number,
        token,
        activatedById: by,
      },
      select: { id: true },
    });
    return row.id;
  }

  /**
   * A license that reaches the installation without a person (decision 36 + B32): `LICENSE_TOKEN`
   * at boot or the automatic delivery of the Panel Acadexy. Same checks as "Mi plan" except the
   * legal acceptance, which stays pending for the SYSTEM_ADMIN (14 days). ACTIVATED = stored now,
   * UNCHANGED = already stored. Throws AppException (LICENSE_INVALID, _OUTDATED, _CUSTOMER_…).
   */
  async activateFromSystem(
    token: string,
    source: 'LICENSE_TOKEN' | 'DELIVERY',
  ): Promise<{ result: 'ACTIVATED' | 'UNCHANGED'; licenseId: string }> {
    const payload = await checkLicense(token, this.keys());
    const created = await this.prisma.client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${LICENSE_LOCK}))`;
      const same = await tx.subscriptionLicense.findUnique({
        where: { licenseId: payload.licenseId },
        select: { id: true },
      });
      if (same) return false;
      assertNotOutdated(payload, (await currentLicense(tx))?.issuedAt ?? null);
      const profile = await this.legal.profile(tx);
      if (profile) assertSameCustomer(payload, profile);
      const id = await this.insert(tx, payload, token.trim(), null);
      await this.audit.record(
        tx,
        { userId: null, role: null },
        {
          action: 'CREATE',
          entity: 'subscription_license',
          entityId: id,
          after: { ...licenseAudit(payload, []), source },
        },
      );
      return true;
    });
    if (created) await this.subscription.invalidate();
    return { result: created ? 'ACTIVATED' : 'UNCHANGED', licenseId: payload.licenseId };
  }

  /**
   * `LICENSE_TOKEN` (Railway variable): activated at boot when newer than the license in force.
   * Never stops the boot and never logs the token.
   */
  async onApplicationBootstrap(): Promise<void> {
    const token = this.config.LICENSE_TOKEN;
    if (!token) return;
    try {
      // B39: outside a request → the deployment academy.
      const { result } = await this.deployment.run(() =>
        this.activateFromSystem(token, 'LICENSE_TOKEN'),
      );
      if (result === 'ACTIVATED') this.logger.log('LICENSE_TOKEN activated');
    } catch (error) {
      const code = error instanceof AppException ? error.code : 'INTERNAL_ERROR';
      this.logger.warn(`LICENSE_TOKEN not activated (${code})`);
    }
  }
}
