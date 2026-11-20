import { ALL_SITES_ROLES } from '@alq/shared';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { AccessContext } from './access-context.js';
import type { AccessTokenClaims } from './access-token.service.js';

/**
 * Loads the caller from Postgres (one query): the session must be alive and the user active.
 * Kept uncached on purpose so logout, revocation and role/site changes apply at once.
 */
@Injectable()
export class AccessContextLoader {
  constructor(private readonly prisma: PrismaService) {}

  async load(claims: AccessTokenClaims, now = new Date()): Promise<AccessContext | null> {
    const session = await this.prisma.client.session.findUnique({
      where: { id: claims.sessionId },
      select: {
        userId: true,
        revokedAt: true,
        expiresAt: true,
        user: {
          select: {
            role: true,
            status: true,
            deletedAt: true,
            mustChangePassword: true,
            // Deleted people keep their row (soft delete): never resolve them as the caller.
            guardian: { select: { id: true, deletedAt: true } },
            student: { select: { id: true, deletedAt: true } },
            siteAssignments: {
              where: { site: { deletedAt: null } },
              select: { siteId: true },
            },
          },
        },
      },
    });
    if (!session || session.userId !== claims.userId) return null;
    if (session.revokedAt || session.expiresAt <= now) return null;
    const { user } = session;
    if (user.status !== 'ACTIVE' || user.deletedAt) return null;

    const allSites = ALL_SITES_ROLES.includes(user.role);
    return {
      userId: claims.userId,
      role: user.role,
      sessionId: claims.sessionId,
      allSites,
      siteIds: user.role === 'SITE_ADMIN' ? user.siteAssignments.map((a) => a.siteId).sort() : [],
      activeSiteId: null,
      guardianId: user.role === 'GUARDIAN' ? liveId(user.guardian) : null,
      studentId: user.role === 'STUDENT' ? liveId(user.student) : null,
      mustChangePassword: user.mustChangePassword,
    };
  }
}

function liveId(person: { id: string; deletedAt: Date | null } | null): string | null {
  return person && !person.deletedAt ? person.id : null;
}
