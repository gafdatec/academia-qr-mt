import {
  guidesFor,
  ONBOARDING_CHECKLIST_ITEMS,
  ONBOARDING_CHECKLISTS,
  ONBOARDING_TOUR_KEYS,
  ONBOARDING_TOURS,
  type OnboardingDataCheck,
  type OnboardingStateDto,
  type OnboardingStatus,
  type OnboardingTourKey,
  type OnboardingTourStateDto,
  type OnboardingTourUpdateInput,
  tourAllowed,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import { AppException } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { OnboardingChecklist } from './onboarding-checklist.js';

interface Row {
  tourKey: string;
  version: number;
  status: OnboardingStatus;
  step: number;
}

const ROW_SELECT = { tourKey: true, version: true, status: true, step: true } as const;

/** Saved state of `key`; never saved, or saved for an older catalog version → PENDING. */
export function tourState(key: OnboardingTourKey, row: Row | undefined): OnboardingTourStateDto {
  const { version } = ONBOARDING_TOURS[key];
  if (!row || row.version < version) return { key, version, status: 'PENDING', step: 0 };
  return { key, version, status: row.status, step: row.step };
}

/**
 * B23 · onboarding progress of the CALLER (every route is self-service: a user only reads and
 * writes his own rows, `ctx.userId`). The catalog decides which guides a role may save.
 */
@Injectable()
export class OnboardingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly checklist: OnboardingChecklist,
  ) {}

  async state(ctx: AccessContext): Promise<OnboardingStateDto> {
    const rows = await this.prisma.client.userOnboarding.findMany({
      where: { userId: ctx.userId },
      select: ROW_SELECT,
    });
    const byKey = new Map(rows.map((row) => [row.tourKey, row]));
    const of = (key: OnboardingTourKey) => tourState(key, byKey.get(key));
    const tours = guidesFor(ctx.role).map(of);

    const ids = ONBOARDING_CHECKLISTS[ctx.role];
    const dataChecks = ids.flatMap((id): OnboardingDataCheck[] => {
      const item = ONBOARDING_CHECKLIST_ITEMS[id];
      return 'data' in item ? [item.data] : [];
    });
    const done = await this.checklist.done(ctx, dataChecks);
    const items = ids.map((id) => {
      const item = ONBOARDING_CHECKLIST_ITEMS[id];
      return {
        id,
        done: 'data' in item ? done.has(item.data) : of(item.tour).status === 'COMPLETED',
      };
    });
    return {
      welcome: of('welcome').status,
      tours,
      checklist: { dismissed: of('checklist').status === 'DISMISSED', items },
    };
  }

  async save(
    ctx: AccessContext,
    key: OnboardingTourKey,
    input: OnboardingTourUpdateInput,
  ): Promise<OnboardingTourStateDto> {
    if (!tourAllowed(ctx.role, key)) {
      throw new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN', {
        detail: 'This guide is not available for your role.',
      });
    }
    const { version } = ONBOARDING_TOURS[key];
    const data = { version, status: input.status, step: input.step };
    const row = await this.prisma.client.userOnboarding.upsert({
      where: { userId_tourKey: { userId: ctx.userId, tourKey: key } },
      create: { userId: ctx.userId, tourKey: key, ...data },
      update: data,
      select: ROW_SELECT,
    });
    return tourState(key, row);
  }

  /** "Reiniciar guías": every row back to PENDING (welcome and checklist too). */
  async reset(ctx: AccessContext): Promise<OnboardingStateDto> {
    await this.prisma.client.userOnboarding.updateMany({
      where: { userId: ctx.userId },
      data: { status: 'PENDING', step: 0 },
    });
    return this.state(ctx);
  }

  /**
   * "No volver a mostrar": the welcome, the checklist card and every guide not completed yet
   * are DISMISSED for the current versions (completed guides stay completed).
   */
  async dismissAll(ctx: AccessContext): Promise<OnboardingStateDto> {
    const db = this.prisma.client;
    const keys = ONBOARDING_TOUR_KEYS.filter((key) => tourAllowed(ctx.role, key));
    const rows = await db.userOnboarding.findMany({
      where: { userId: ctx.userId },
      select: ROW_SELECT,
    });
    const byKey = new Map(rows.map((row) => [row.tourKey, row]));
    const open = keys.filter((key) => tourState(key, byKey.get(key)).status !== 'COMPLETED');
    await db.$transaction(
      open.map((key) => {
        const data = { version: ONBOARDING_TOURS[key].version, status: 'DISMISSED' as const };
        return db.userOnboarding.upsert({
          where: { userId_tourKey: { userId: ctx.userId, tourKey: key } },
          create: { userId: ctx.userId, tourKey: key, ...data, step: 0 },
          update: data,
          select: { tourKey: true },
        });
      }),
    );
    return this.state(ctx);
  }
}
