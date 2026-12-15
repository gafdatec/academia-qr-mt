import { randomInt } from 'node:crypto';
import type { GuardianCreateInput, StudentCreateInput, StudentGuardianInput } from '@alq/shared';
import { ACADEMY_HEADER, academyOrigin, SITE_HEADER } from '@alq/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { expect } from 'vitest';
import { type Fixtures, ORIGIN, type Session } from './fixtures.js';

/** Random valid DNI. The e2e database is not reset between runs: never hardcode documents. */
export function uniqueDni(): string {
  return String(randomInt(10_000_000, 100_000_000));
}

/** Last names carry the Fixtures tag so `cleanupPeople` only touches this file's rows. */
export function newGuardian(
  tag: string,
  overrides: Partial<GuardianCreateInput> = {},
): GuardianCreateInput {
  const dni = uniqueDni();
  return {
    firstName: 'Apoderado',
    lastName: `G ${tag}`,
    documentNumber: dni,
    phone: '987654321',
    email: `e2e-g${dni}@test.local`,
    dataConsent: true,
    ...overrides,
  };
}

export function asNew(
  guardian: GuardianCreateInput,
  extra: Partial<StudentGuardianInput> = {},
): StudentGuardianInput {
  return { mode: 'new', relationship: 'MOTHER', guardian, ...extra } as StudentGuardianInput;
}

export function asExisting(documentNumber: string, extra: Record<string, unknown> = {}) {
  return {
    mode: 'existing',
    documentNumber,
    relationship: 'FATHER',
    ...extra,
  } as StudentGuardianInput;
}

export function studentPayload(
  tag: string,
  overrides: Partial<StudentCreateInput> = {},
): StudentCreateInput {
  return {
    firstName: 'Alumno',
    lastName: `S ${tag}`,
    documentNumber: uniqueDni(),
    birthDate: '2015-06-15',
    enrollmentDate: '2026-03-01',
    guardians: [asNew(newGuardian(tag))],
    ...overrides,
  };
}

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

/** Thin HTTP client: one session per role name, optional x-site-id and (B40) academy subdomain. */
export class Api {
  readonly sessions: Record<string, Session> = {};
  /** B40, pool: subdomain each role name uses (its X-Academy and Origin). */
  readonly academies: Record<string, string> = {};
  private readonly http: ReturnType<typeof request>;

  constructor(app: NestExpressApplication) {
    this.http = request(app.getHttpServer());
  }

  call(who: string, method: Method, path: string, site?: string) {
    const slug = this.academies[who];
    const req = this.http[method](`/api/v1${path}`)
      .set('Origin', slug ? academyOrigin(ORIGIN, slug) : ORIGIN)
      .set('Cookie', this.sessions[who]?.cookie ?? '');
    if (slug) req.set(ACADEMY_HEADER, slug);
    return site ? req.set(SITE_HEADER, site) : req;
  }

  /** Creates a student (201 asserted) and returns its body. */
  async createStudent(who: string, payload: StudentCreateInput, site?: string) {
    const res = await this.call(who, 'post', '/students', site).send(payload);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as StudentBody;
  }
}

export interface StudentBody {
  id: string;
  site: { id: string; code: string };
  firstName: string;
  documentNumber: string;
  status: string;
  hasPhoto: boolean;
  hasAccount: boolean;
  notes: string | null;
  account: { userId: string; username: string; status: string } | null;
  guardians: {
    guardianId: string;
    isPrimary: boolean;
    relationship: string;
    phone: string | null;
    email: string | null;
    imageConsent: boolean;
  }[];
}

/** Soft-deletes the people and portal accounts created by a test file. */
export async function cleanupPeople(fx: Fixtures): Promise<void> {
  const tagLike = fx.tag;
  const now = new Date();
  const students = await fx.db.student.findMany({
    where: { lastName: { contains: tagLike } },
    select: { id: true, userId: true },
  });
  const guardians = await fx.db.guardian.findMany({
    where: { lastName: { contains: tagLike } },
    select: { id: true, userId: true },
  });
  const userIds = [...students, ...guardians].flatMap((p) => (p.userId ? [p.userId] : []));
  await fx.db.session.updateMany({
    where: { userId: { in: userIds }, revokedAt: null },
    data: { revokedAt: now },
  });
  await fx.db.user.updateMany({
    where: { id: { in: userIds } },
    data: { status: 'INACTIVE', deletedAt: now },
  });
  await fx.db.student.updateMany({
    where: { id: { in: students.map((s) => s.id) }, deletedAt: null },
    data: { deletedAt: now },
  });
  await fx.db.guardian.updateMany({
    where: { id: { in: guardians.map((g) => g.id) }, deletedAt: null },
    data: { deletedAt: now },
  });
}

/** Portal account created directly in the DB (no temporary password), then logged in. */
export async function familyLogin(
  fx: Fixtures,
  app: NestExpressApplication,
  login: (app: NestExpressApplication, username: string) => Promise<Session>,
  kind: 'guardian' | 'student',
  personId: string,
  name: string,
): Promise<{ userId: string; session: Session }> {
  const user = await fx.user(name, kind === 'guardian' ? 'GUARDIAN' : 'STUDENT');
  if (kind === 'guardian') {
    await fx.db.guardian.update({ where: { id: personId }, data: { userId: user.id } });
  } else {
    await fx.db.student.update({ where: { id: personId }, data: { userId: user.id } });
  }
  return { userId: user.id, session: await login(app, user.username) };
}
