import {
  centsToMoney,
  limaClock,
  renderWhatsappMessage,
  type WhatsappReminderPreviewDto,
  type WhatsappReminderRecordInput,
  type WhatsappReminderResultDto,
  whatsappUrl,
} from '@alq/shared';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { type AccessContext, scopeWhere } from '../../common/auth/access-context.js';
import type { RequestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { Clock } from '../../infra/clock/clock.js';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { academyName } from '../../infra/prisma/academy-name.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { cents } from '../billing/billing.db.js';
import { studentNotFound, type Tx } from '../people/people.db.js';
import { maskedOrNull, overdueCharges, reminderGuardians } from './whatsapp.db.js';
import { messageValues } from './whatsapp-message.js';
import { WhatsappSettingsService } from './whatsapp-settings.service.js';

const noDebt = () =>
  new AppException(HttpStatus.CONFLICT, 'NO_OVERDUE_DEBT', {
    detail: 'The student has no overdue payments.',
  });
const noWhatsapp = () =>
  new AppException(HttpStatus.CONFLICT, 'GUARDIAN_WITHOUT_WHATSAPP', {
    detail: 'The guardian has no mobile number that can receive WhatsApp.',
  });

/**
 * B37 (decision 75) · debt reminders by WhatsApp with a `wa.me` link. The API writes the
 * message (academy template + real figures) so the admin cannot send wrong amounts; the web
 * opens the link and then records it: one `charge_reminders` row per overdue charge (counter per
 * charge), once per `clientRef`, plus an audit entry with ids and amounts only (never the
 * phone or the text). No daily limit: the admin decides when to write to a family.
 */
@Injectable()
export class WhatsappRemindersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: WhatsappSettingsService,
    private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private today(): string {
    return limaClock(this.clock.now()).date;
  }

  private async student(ctx: AccessContext, studentId: string) {
    const student = await this.prisma.client.student.findFirst({
      where: { AND: [{ id: studentId }, scopeWhere(ctx)], deletedAt: null, anonymizedAt: null },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        siteId: true,
        site: { select: { name: true, phone: true, paymentGraceDays: true } },
      },
    });
    if (!student) throw studentNotFound();
    return student;
  }

  async preview(
    ctx: AccessContext,
    studentId: string,
    guardianId?: string,
  ): Promise<WhatsappReminderPreviewDto> {
    const student = await this.student(ctx, studentId);
    const db = this.prisma.client;
    const [charges, guardians, settings] = await Promise.all([
      overdueCharges(db, studentId, this.today(), student.site.paymentGraceDays),
      reminderGuardians(db, studentId),
      this.settings.get(),
    ]);
    if (charges.length === 0) throw noDebt();
    const chosen = guardianId ? guardians.find((g) => g.id === guardianId) : guardians[0];
    if (guardianId && !chosen) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', {
        detail: 'The guardian is not linked to the student or does not receive notices.',
      });
    }
    const message = renderWhatsappMessage(
      settings.template,
      messageValues({
        academyName: academyName(this.config),
        guardianFirstName: chosen?.firstName ?? '',
        studentFirstName: student.firstName,
        studentLastName: student.lastName,
        siteName: student.site.name,
        sitePhone: student.site.phone,
        paymentMethods: settings.paymentMethods,
        charges: charges.map((c) => ({
          description: c.description,
          dueDate: c.due_date,
          overdueCents: cents(c.amount),
        })),
      }),
    );
    return {
      studentId,
      studentName: `${student.firstName} ${student.lastName}`,
      overdueAmount: centsToMoney(charges.reduce((sum, c) => sum + cents(c.amount), 0)),
      charges: charges.map((c) => ({
        chargeId: c.id,
        description: c.description,
        dueDate: c.due_date,
        overdueAmount: c.amount,
        reminderCount: c.reminders,
      })),
      guardians: guardians.map((g) => ({
        guardianId: g.id,
        fullName: `${g.firstName} ${g.lastName}`,
        isPrimary: g.isPrimary,
        phoneMasked: maskedOrNull(g.whatsapp),
      })),
      guardianId: chosen?.id ?? null,
      message,
      url: chosen?.whatsapp ? whatsappUrl(chosen.whatsapp, message) : null,
    };
  }

  async record(
    ctx: AccessContext,
    studentId: string,
    input: WhatsappReminderRecordInput,
    meta: RequestMeta,
  ): Promise<WhatsappReminderResultDto> {
    const student = await this.student(ctx, studentId);
    const today = this.today();
    return this.prisma.client.$transaction(async (tx: Tx) => {
      const guardian = (await reminderGuardians(tx, studentId)).find(
        (g) => g.id === input.guardianId,
      );
      if (!guardian) {
        throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND', {
          detail: 'The guardian is not linked to the student or does not receive notices.',
        });
      }
      if (!guardian.whatsapp) throw noWhatsapp();
      // Recomputed here: the counter only grows for charges that are really overdue now.
      const charges = await overdueCharges(tx, studentId, today, student.site.paymentGraceDays);
      if (charges.length === 0) throw noDebt();
      const { count } = await tx.chargeReminder.createMany({
        data: charges.map((c) => ({
          chargeId: c.id,
          studentId,
          siteId: student.siteId,
          guardianId: guardian.id,
          channel: 'WHATSAPP' as const,
          clientRef: input.clientRef,
          sentById: ctx.userId,
        })),
        skipDuplicates: true,
      });
      if (count > 0) {
        await this.audit.record(
          tx,
          { userId: ctx.userId, role: ctx.role },
          {
            action: 'WHATSAPP_REMINDER',
            entity: 'student',
            entityId: studentId,
            siteId: student.siteId,
            // Ids and amounts only: never the phone number or the message text.
            after: {
              channel: 'WHATSAPP',
              guardianId: guardian.id,
              charges: count,
              overdueAmount: centsToMoney(charges.reduce((s, c) => s + cents(c.amount), 0)),
            },
          },
          meta,
        );
      }
      return {
        studentId,
        outcome: count > 0 ? ('RECORDED' as const) : ('DUPLICATE' as const),
        charges: count,
      };
    });
  }
}
