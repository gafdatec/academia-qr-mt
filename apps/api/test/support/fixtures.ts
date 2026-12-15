import { randomBytes, randomInt } from 'node:crypto';
import type { PrismaClient } from '@alq/database';
import {
  ACADEMY_HEADER,
  ACCESS_COOKIE,
  academyOrigin,
  REFRESH_COOKIE,
  type SiteCreateInput,
  type UserRole,
} from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../../src/infra/prisma/prisma.service.js';
import { PasswordHasher } from '../../src/modules/auth/password-hasher.js';

export const PASSWORD = 'E2e-Password-2026!';
export const ORIGIN = 'http://localhost:3000';

/**
 * Unique, valid site code per call (`sites_code_format_chk`): Z + 4 random A-Z + '-' + 2 digits,
 * e.g. ZQKWP-37. The e2e database is not reset between runs, so never hardcode codes.
 */
export function uniqueSiteCode(): string {
  const letters = Array.from(randomBytes(4), (b) => String.fromCharCode(65 + (b % 26))).join('');
  return `Z${letters}-${String(randomInt(10, 100))}`;
}

/** Unique lowercase email per call. */
export function uniqueEmail(label: string): string {
  return `e2e-${label}-${randomBytes(5).toString('hex')}@test.local`;
}

/** Minimal payload that passes SiteCreateSchema; tests override only what they test. */
export function validSitePayload(overrides: Partial<SiteCreateInput> = {}): SiteCreateInput {
  return {
    code: uniqueSiteCode(),
    name: 'Local e2e',
    address: 'Av. Prueba 123',
    district: 'San Borja',
    ...overrides,
  };
}

/**
 * Creates uniquely named sites/users for one test file and soft-deletes them afterwards
 * (audit_logs are append-only, so rows referenced by audits are never hard-deleted).
 */
export class Fixtures {
  readonly tag = randomBytes(4).toString('hex');
  readonly db: PrismaClient;
  private readonly hasher = new PasswordHasher();
  private readonly userIds: string[] = [];
  private readonly siteIds: string[] = [];
  private hash?: Promise<string>;

  constructor(readonly app: NestExpressApplication) {
    this.db = app.get(PrismaService).client;
  }

  async site(n: number): Promise<string> {
    const code = uniqueSiteCode();
    const site = await this.db.site.create({
      data: {
        code,
        name: `E2E ${this.tag} ${n}`,
        address: 'Av. Test 123',
        district: 'San Borja',
      },
      select: { id: true },
    });
    this.siteIds.push(site.id);
    return site.id;
  }

  /** An ACTIVE student of `siteId` (blocks deleting that site). */
  async student(siteId: string): Promise<string> {
    const row = await this.db.student.create({
      data: {
        siteId,
        firstName: 'E2E',
        lastName: `Alumno ${this.tag}`,
        documentNumber: String(randomInt(10_000_000, 100_000_000)),
        birthDate: new Date('2015-01-01'),
        enrollmentDate: new Date('2026-01-05'),
      },
      select: { id: true },
    });
    return row.id;
  }

  async user(
    name: string,
    role: UserRole,
    opts: { sites?: string[]; mustChangePassword?: boolean; email?: boolean } = {},
  ): Promise<{ id: string; username: string; email: string | null }> {
    this.hash ??= this.hasher.hash(PASSWORD);
    const username = `e2e-${name}-${this.tag}@test.local`;
    const email = opts.email === false ? null : username;
    const user = await this.db.user.create({
      data: {
        username,
        email,
        role,
        passwordHash: await this.hash,
        firstName: 'E2E',
        lastName: name,
        mustChangePassword: opts.mustChangePassword ?? false,
        siteAssignments: opts.sites
          ? { create: opts.sites.map((siteId) => ({ siteId })) }
          : undefined,
      },
      select: { id: true },
    });
    this.userIds.push(user.id);
    return { id: user.id, username, email };
  }

  async cleanup(): Promise<void> {
    const now = new Date();
    await this.db.session.updateMany({
      where: { userId: { in: this.userIds }, revokedAt: null },
      data: { revokedAt: now },
    });
    await this.db.user.updateMany({
      where: { id: { in: this.userIds } },
      data: { deletedAt: now, status: 'INACTIVE' },
    });
    await this.db.site.updateMany({
      where: { id: { in: this.siteIds } },
      data: { deletedAt: now },
    });
  }
}

export interface Session {
  cookie: string;
  access: string;
  refresh: string;
}

/** Extracts `name=value` of a Set-Cookie header. */
export function cookieValue(res: request.Response, name: string): string | undefined {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const line = raw?.find((c) => c.startsWith(`${name}=`));
  return line?.slice(name.length + 1).split(';')[0];
}

export function sessionCookie(access: string, refresh: string): string {
  return `${ACCESS_COOKIE}=${access}; ${REFRESH_COOKIE}=${refresh}`;
}

export async function login(
  app: NestExpressApplication,
  username: string,
  password = PASSWORD,
  academy?: string,
): Promise<Session> {
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .set(
      academy
        ? { Origin: academyOrigin(ORIGIN, academy), [ACADEMY_HEADER]: academy }
        : { Origin: ORIGIN },
    )
    .send({ username, password })
    .expect(200);
  const access = cookieValue(res, ACCESS_COOKIE);
  const refresh = cookieValue(res, REFRESH_COOKIE);
  if (!access || !refresh) throw new Error('login did not set both cookies');
  return { access, refresh, cookie: sessionCookie(access, refresh) };
}
