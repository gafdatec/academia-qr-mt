import type { OnboardingDataCheck } from '@alq/shared';
import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

type SiteFilter = Record<string, never> | { siteId: { in: string[] } };

/**
 * B23 · data items of "Primeros pasos": does the caller's scope already have the record?
 * Only `exists` queries (the answer is a boolean per item, never a count or a name).
 * The scope is every site of the caller (SYSTEM/GENERAL_ADMIN: all; SITE_ADMIN: his assigned
 * sites), on purpose NOT the site selector: the list is about setting up the academy.
 * Families have no data items (`ONBOARDING_CHECKLISTS`): they get an empty set.
 */
@Injectable()
export class OnboardingChecklist {
  constructor(private readonly prisma: PrismaService) {}

  async done(
    ctx: AccessContext,
    checks: readonly OnboardingDataCheck[],
  ): Promise<Set<OnboardingDataCheck>> {
    const scope = siteFilter(ctx);
    if (!scope || checks.length === 0) return new Set();
    const results = await Promise.all(
      checks.map(async (check) => [check, await this.exists(check, ctx, scope)] as const),
    );
    return new Set(results.filter(([, found]) => found).map(([check]) => check));
  }

  private async exists(
    check: OnboardingDataCheck,
    ctx: AccessContext,
    scope: SiteFilter,
  ): Promise<boolean> {
    const db = this.prisma.client;
    const select = { id: true } as const;
    switch (check) {
      case 'sites':
        return found(
          await db.site.findFirst({
            where: { deletedAt: null, ...(ctx.allSites ? {} : { id: { in: ctx.siteIds } }) },
            select,
          }),
        );
      case 'users':
        // Only in the SYSTEM_ADMIN list: a site admin to run each site.
        return found(
          await db.user.findFirst({ where: { role: 'SITE_ADMIN', deletedAt: null }, select }),
        );
      case 'fee-plans':
        return found(await db.feePlan.findFirst({ where: { ...scope }, select }));
      case 'groups':
        return found(await db.group.findFirst({ where: { ...scope, deletedAt: null }, select }));
      case 'students':
        // A student is always created with a guardian (STUDENT_NEEDS_GUARDIAN).
        return found(await db.student.findFirst({ where: { ...scope, deletedAt: null }, select }));
      case 'attendance':
        return found(await db.attendance.findFirst({ where: { ...scope }, select }));
      case 'payments':
        return found(await db.payment.findFirst({ where: { ...scope, status: 'VALID' }, select }));
    }
  }
}

function found(row: { id: string } | null): boolean {
  return row !== null;
}

/** null = no staff scope (families): nothing to count. */
export function siteFilter(ctx: AccessContext): SiteFilter | null {
  if (ctx.allSites) return {};
  if (ctx.role === 'SITE_ADMIN') return { siteId: { in: ctx.siteIds } };
  return null;
}
