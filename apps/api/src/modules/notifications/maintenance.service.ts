import { AUTH_POLICY, type CatalogRefreshResult, type MaintenanceRunResultDto } from '@alq/shared';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { DeletedPhotoPurger } from '../students/deleted-photo-purger.js';
import { LicenseDeliveryService } from '../subscription/license-delivery.service.js';
import { PlanCatalogService } from '../subscription/plan-catalog.service.js';

/** Retention (ARQUITECTURA §7.4, B11). */
export const RETENTION = {
  /** Expired sessions (refresh tokens) are useless after their expiry. */
  sessionsDaysAfterExpiry: 1,
  resetTokensDaysAfterExpiry: 1,
  /** SENT / FAILED / CANCELLED outbox rows. */
  emailsDays: 90,
  readNotificationsDays: 180,
  unreadNotificationsDays: 365,
} as const;

/**
 * Daily housekeeping (`POST /cron/maintenance`): reset links never stay in the outbox after the
 * email left (or its link expired), expired sessions and reset tokens are purged, and old
 * outbox rows and notifications are deleted. B16: photos of deleted students are removed from
 * the bucket (retries a failed removal after a delete and catches older rows). B30: downloads the
 * signed plan catalog of the Panel Acadexy (decision 64, no extra Railway service). B32: pulls the
 * license the panel sealed for this installation and activates it (decision 66).
 */
@Injectable()
export class MaintenanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly photos: DeletedPhotoPurger,
    private readonly catalog: PlanCatalogService,
    private readonly licenses: LicenseDeliveryService,
  ) {}

  /** One academy, catalog and license included (dedicated installation). */
  async run(): Promise<MaintenanceRunResultDto> {
    const counts = await this.housekeeping();
    const catalog = await this.refreshCatalog();
    const license = await this.licenses.check().catch((): MaintenanceRunResultDto['license'] => ({
      result: 'UNAVAILABLE',
      licenseId: null,
      code: null,
      acknowledged: false,
    }));
    return { ...counts, catalog, license };
  }

  refreshCatalog(): Promise<CatalogRefreshResult> {
    return this.catalog.refresh();
  }

  /** The rows and photos of the current academy (B41: what a pool repeats per academy). */
  async housekeeping(): Promise<Omit<MaintenanceRunResultDto, 'catalog' | 'license'>> {
    const db = this.prisma.client;
    const ttl = AUTH_POLICY.passwordResetTtlMinutes;
    // A reset email still waiting after its link expired is pointless: cancel it.
    await db.$executeRaw`
      UPDATE email_outbox SET status = 'CANCELLED', last_error = 'LINK_EXPIRED', updated_at = now()
       WHERE template = 'PASSWORD_RESET' AND status = 'PENDING'
         AND created_at < now() - make_interval(mins => ${ttl}::int)`;
    const resetLinksCleared = await db.$executeRaw`
      UPDATE email_outbox SET payload = payload - 'resetUrl', updated_at = now()
       WHERE template = 'PASSWORD_RESET' AND status IN ('SENT', 'FAILED', 'CANCELLED')
         AND payload->>'resetUrl' IS NOT NULL`;
    const sessionsDeleted = await db.$executeRaw`
      DELETE FROM sessions
       WHERE expires_at < now() - make_interval(days => ${RETENTION.sessionsDaysAfterExpiry}::int)`;
    const resetTokensDeleted = await db.$executeRaw`
      DELETE FROM password_reset_tokens
       WHERE expires_at < now() - make_interval(days => ${RETENTION.resetTokensDaysAfterExpiry}::int)`;
    const emailsDeleted = await db.$executeRaw`
      DELETE FROM email_outbox
       WHERE status IN ('SENT', 'FAILED', 'CANCELLED')
         AND created_at < now() - make_interval(days => ${RETENTION.emailsDays}::int)`;
    const notificationsDeleted = await db.$executeRaw`
      DELETE FROM notifications
       WHERE (read_at IS NOT NULL
              AND read_at < now() - make_interval(days => ${RETENTION.readNotificationsDays}::int))
          OR created_at < now() - make_interval(days => ${RETENTION.unreadNotificationsDays}::int)`;
    const deletedStudentPhotosRemoved = await this.photos.purge();
    return {
      resetLinksCleared,
      sessionsDeleted,
      resetTokensDeleted,
      emailsDeleted,
      notificationsDeleted,
      deletedStudentPhotosRemoved,
    };
  }
}
