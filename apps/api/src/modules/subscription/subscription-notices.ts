import {
  addDaysIso,
  computeSubscriptionState,
  EMAIL_QUOTA_NOTICE_PERCENT,
  isAtLimit,
  isNearLimit,
  legalDate,
  NEAR_LIMIT_PERCENT,
} from '@alq/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { readEmailQuota } from '../../infra/mail/email-quota.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { countPlanStudents, SubscriptionService } from './subscription.service.js';

/** Days before `paidUntil` when the SYSTEM_ADMIN is told the subscription is about to end. */
export const EXPIRY_NOTICE_DAYS = [5, 1] as const;

interface Notice {
  key: string;
  title: string;
  body: string;
}

/**
 * In-app notices for every SYSTEM_ADMIN, run by `/cron/reminders` (B17): 5 and 1 days before
 * `paidUntil`, every day of the grace period, and once at 90 % and once at 100 % of the limit
 * (per license, so an upgrade warns again). B24: without a license the 90 % / 100 % notices
 * use the free trial's limit, once per trial and only while the trial lasts. B42: in a pool, once
 * a month at 80 % and at 100 % of the emails of the plan. Idempotent through
 * `notifications.dedupe_key`.
 */
@Injectable()
export class SubscriptionNotices {
  private readonly logger = new Logger(SubscriptionNotices.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly subscription: SubscriptionService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async run(today: string): Promise<number> {
    const snap = await this.subscription.load();
    // B40: suspended by the Panel (pool): "Mi plan" already says what to do.
    if (snap.suspendedOn) return 0;
    const license = snap.license;
    const notices: Notice[] = [];
    if (license) {
      notices.push(...this.expiry(today, license.licenseId, license.paidUntil, license.graceDays));
    } else {
      const trial = computeSubscriptionState({
        today,
        trialStartedOn: snap.trialStartedOn,
        license: null,
        legalDeadline: null,
      });
      // A trial that ended suspends the staff: "Mi plan" already says what to do.
      if (trial.state !== 'TRIAL') return 0;
    }
    const limit = this.subscription.limitFor(license);
    const used = await countPlanStudents(this.prisma.client);
    const limitNotice = license
      ? this.planLimit(license.licenseId, used, limit)
      : this.trialLimit(used, limit);
    if (limitNotice) notices.push(limitNotice);
    const emailNotice = await this.emailQuota();
    if (emailNotice) notices.push(emailNotice);
    if (notices.length === 0) return 0;
    const admins = await this.prisma.client.user.findMany({
      where: { role: 'SYSTEM_ADMIN', status: 'ACTIVE', deletedAt: null },
      select: { id: true },
    });
    const data = admins.flatMap((a) =>
      notices.map((n) => ({
        userId: a.id,
        siteId: null,
        type: 'SYSTEM' as const,
        title: n.title,
        body: n.body.slice(0, 1000),
        data: { subscription: true },
        dedupeKey: `${n.key}:${a.id}`,
      })),
    );
    if (data.length === 0) return 0;
    const { count } = await this.prisma.client.notification.createMany({
      data,
      skipDuplicates: true,
    });
    if (count > 0) this.logger.log(`subscription notices: ${count} notification(s)`);
    return count;
  }

  private async emailQuota(): Promise<Notice | null> {
    if (this.config.TENANCY_MODE !== 'pool') return null;
    const { used, limit, month } = await readEmailQuota(this.prisma.client, new Date());
    if (used >= limit) {
      return {
        key: `email-quota-100:${month}:${limit}`,
        title: 'Se agotaron los correos del mes',
        body: `Tu academia ya envió los ${limit} correos que incluye tu plan este mes. Los avisos a las familias se ven solo en el portal hasta el próximo mes. Para tener más correos, mejora tu plan en "Mi plan".`,
      };
    }
    if (used * 100 >= limit * EMAIL_QUOTA_NOTICE_PERCENT) {
      return {
        key: `email-quota-80:${month}:${limit}`,
        title: `Usaste el ${EMAIL_QUOTA_NOTICE_PERCENT} % de los correos del mes`,
        body: `Tu academia envió ${used} de los ${limit} correos que incluye tu plan este mes. Si se agotan, los avisos a las familias se verán solo en el portal hasta el próximo mes.`,
      };
    }
    return null;
  }

  private expiry(today: string, licenseId: string, paidUntil: string, graceDays: number): Notice[] {
    const notices: Notice[] = [];
    const daysLeft = EXPIRY_NOTICE_DAYS.find((d) => addDaysIso(today, d) === paidUntil);
    if (daysLeft !== undefined) {
      notices.push({
        key: `sub-expiring:${licenseId}:${daysLeft}`,
        title: 'Tu suscripción está por vencer',
        body: `Tu suscripción vence en ${daysLeft} ${daysLeft === 1 ? 'día' : 'días'} (${legalDate(paidUntil)}). Renuévala en "Mi plan" para no perder el acceso.`,
      });
    }
    const graceEnd = addDaysIso(paidUntil, graceDays);
    if (today > paidUntil && today <= graceEnd) {
      notices.push({
        key: `sub-grace:${licenseId}:${today}`,
        title: 'Tu suscripción venció',
        body: `Tu suscripción venció el ${legalDate(paidUntil)}. Si no se renueva, el acceso del personal se suspenderá el ${legalDate(addDaysIso(graceEnd, 1))}.`,
      });
    }
    return notices;
  }

  private planLimit(licenseId: string, used: number, limit: number | null): Notice | null {
    if (isAtLimit(used, limit)) {
      return {
        key: `sub-limit-100:${licenseId}`,
        title: 'Llegaste al límite de alumnos',
        body: `Tienes ${used} de ${limit} alumnos del plan: no se pueden registrar más. Mejora tu plan en "Mi plan".`,
      };
    }
    if (isNearLimit(used, limit)) {
      return {
        key: `sub-limit-90:${licenseId}`,
        title: `Usas el ${NEAR_LIMIT_PERCENT} % de tu plan`,
        body: `Tienes ${used} de ${limit} alumnos del plan. Puedes mejorar a Estándar o Ilimitado en "Mi plan".`,
      };
    }
    return null;
  }

  /** B24: the trial has the Básico limit, so only a bigger plan makes room for more students. */
  private trialLimit(used: number, limit: number | null): Notice | null {
    if (isAtLimit(used, limit)) {
      return {
        key: 'sub-limit-100:trial',
        title: 'Llegaste al límite de la prueba gratis',
        body: `Tienes ${used} de ${limit} alumnos de la prueba gratis: no se pueden registrar más. Para tener más alumnos, elige el plan Estándar o Ilimitado en "Mi plan".`,
      };
    }
    if (isNearLimit(used, limit)) {
      return {
        key: 'sub-limit-90:trial',
        title: `Usas el ${NEAR_LIMIT_PERCENT} % de la prueba gratis`,
        body: `Tienes ${used} de ${limit} alumnos de la prueba gratis. Para tener más de ${limit} alumnos, elige el plan Estándar o Ilimitado en "Mi plan".`,
      };
    }
    return null;
  }
}
