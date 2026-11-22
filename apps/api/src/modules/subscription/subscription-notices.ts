import { addDaysIso, isAtLimit, isNearLimit, legalDate, NEAR_LIMIT_PERCENT } from '@alq/shared';
import { Injectable, Logger } from '@nestjs/common';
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
 * (per license, so an upgrade warns again). Idempotent through `notifications.dedupe_key`.
 */
@Injectable()
export class SubscriptionNotices {
  private readonly logger = new Logger(SubscriptionNotices.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly subscription: SubscriptionService,
  ) {}

  async run(today: string): Promise<number> {
    const snap = await this.subscription.load();
    const license = snap.license;
    if (!license) return 0;
    const notices: Notice[] = [];
    const daysLeft = EXPIRY_NOTICE_DAYS.find((d) => addDaysIso(today, d) === license.paidUntil);
    if (daysLeft !== undefined) {
      notices.push({
        key: `sub-expiring:${license.licenseId}:${daysLeft}`,
        title: 'Tu suscripción está por vencer',
        body: `Tu suscripción vence en ${daysLeft} ${daysLeft === 1 ? 'día' : 'días'} (${legalDate(license.paidUntil)}). Renuévala en "Mi plan" para no perder el acceso.`,
      });
    }
    const graceEnd = addDaysIso(license.paidUntil, license.graceDays);
    if (today > license.paidUntil && today <= graceEnd) {
      notices.push({
        key: `sub-grace:${license.licenseId}:${today}`,
        title: 'Tu suscripción venció',
        body: `Tu suscripción venció el ${legalDate(license.paidUntil)}. Si no se renueva, el acceso del personal se suspenderá el ${legalDate(addDaysIso(graceEnd, 1))}.`,
      });
    }
    const limit = license.studentLimit;
    const used = await countPlanStudents(this.prisma.client);
    if (isAtLimit(used, limit)) {
      notices.push({
        key: `sub-limit-100:${license.licenseId}`,
        title: 'Llegaste al límite de alumnos',
        body: `Tienes ${used} de ${limit} alumnos del plan: no se pueden registrar más. Mejora tu plan en "Mi plan".`,
      });
    } else if (isNearLimit(used, limit)) {
      notices.push({
        key: `sub-limit-90:${license.licenseId}`,
        title: `Usas el ${NEAR_LIMIT_PERCENT} % de tu plan`,
        body: `Tienes ${used} de ${limit} alumnos del plan. Puedes mejorar a Estándar o Multisede en "Mi plan".`,
      });
    }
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
}
