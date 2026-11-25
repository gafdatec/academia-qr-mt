import type { Prisma } from '@alq/database';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';
import { countPlanStudents, SubscriptionService } from './subscription.service.js';

type Db = Prisma.TransactionClient;

/** One lock for every write that can add a counted student (decision 35). */
export const PLAN_LIMIT_LOCK = 'plan-limit';

export interface PlanSlots {
  limit: number | null;
  used: number;
  free: number | null;
}

/**
 * Student limit of the plan (B17) or, without a license, of the free trial (B24): create, restore, WITHDRAWN → ACTIVE/SUSPENDED and the bulk
 * load call {@link assertRoom} inside their write transaction. The transaction-scoped advisory
 * lock serializes them, so two parallel creates can never both take the last free slot.
 */
@Injectable()
export class PlanLimitService {
  constructor(private readonly subscription: SubscriptionService) {}

  async assertRoom(tx: Db, adding: number): Promise<void> {
    if (adding <= 0) return;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${PLAN_LIMIT_LOCK}))`;
    const limit = await this.subscription.currentLimit(tx);
    if (limit === null) return;
    const used = await countPlanStudents(tx);
    if (used + adding > limit) {
      // B24: tell the screen whether the limit is the free trial's (only read when rejecting).
      const trial = (await this.subscription.licenseIn(tx)) === null;
      throw new AppException(HttpStatus.CONFLICT, 'PLAN_STUDENT_LIMIT', {
        detail: trial
          ? `The free trial allows ${limit} students and ${used} are in use: hire a plan or withdraw students.`
          : `The plan allows ${limit} students and ${used} are in use: upgrade the plan or withdraw students.`,
        extensions: { limit, used, adding, trial },
      });
    }
  }

  async slots(db: Db): Promise<PlanSlots> {
    const [limit, used] = [await this.subscription.currentLimit(db), await countPlanStudents(db)];
    return { limit, used, free: limit === null ? null : Math.max(0, limit - used) };
  }
}
