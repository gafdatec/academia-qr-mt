// B2 · Demo catalog: staff accounts, sites, fee plans, groups/schedules, guardians.
import { money, time, type Weekday } from './dates.js';
import { DEMO_GUARDIANS, DEMO_SITES, type GuardianKey, MONTHLY_FEE_CENTS } from './demo-data.js';
import type { Tx } from './types.js';

export interface GroupInfo {
  id: string;
  schedules: Map<Weekday, { id: string; start: string }>;
}
export interface DemoCatalog {
  siteIds: Map<string, string>;
  siteAdminIds: Map<string, string>;
  groupInfo: Map<string, GroupInfo>;
  planIds: Map<string, string>;
  guardianIds: Map<GuardianKey, string>;
}

export async function seedCatalog(tx: Tx, passwordHash: string, now: Date): Promise<DemoCatalog> {
  const staff = (
    email: string,
    role: 'GENERAL_ADMIN' | 'SITE_ADMIN',
    firstName: string,
    lastName: string,
  ) =>
    tx.user.create({
      data: {
        username: email,
        email,
        passwordHash,
        role,
        firstName,
        lastName,
        mustChangePassword: false,
      },
      select: { id: true },
    });

  await staff('general@example.com', 'GENERAL_ADMIN', 'Gabriela', 'Mendoza (demo)');

  const siteIds = new Map<string, string>();
  const siteAdminIds = new Map<string, string>();
  const groupInfo = new Map<string, GroupInfo>();
  const planIds = new Map<string, string>();

  for (const s of DEMO_SITES) {
    const site = await tx.site.create({
      data: {
        code: s.code,
        name: s.name,
        address: s.address,
        reference: 'Dato de demostración',
        district: s.district,
        latitude: s.latitude,
        longitude: s.longitude,
        phone: s.phone,
        email: s.email,
      },
      select: { id: true },
    });
    siteIds.set(s.code, site.id);

    const admin = await staff(s.admin.email, 'SITE_ADMIN', s.admin.firstName, s.admin.lastName);
    await tx.userSite.create({ data: { userId: admin.id, siteId: site.id } });
    siteAdminIds.set(s.code, admin.id);

    const regular = await tx.feePlan.create({
      data: {
        siteId: site.id,
        name: 'Mensualidad regular',
        amount: money(MONTHLY_FEE_CENTS),
        billingMode: 'ENROLLMENT_CYCLE',
        cycleDays: null,
        description: 'Plan de demostración: mensualidad del mismo día de inscripción cada mes',
      },
      select: { id: true },
    });
    planIds.set(s.code, regular.id);
    await tx.feePlan.create({
      data: {
        siteId: site.id,
        name: 'Paquete 12 clases',
        amount: money(MONTHLY_FEE_CENTS),
        billingMode: 'SESSION_PACKAGE',
        cycleDays: null,
        sessionsPerCycle: 12,
        description: 'Plan de demostración: 3 clases por semana (sin cobro automático en v1)',
      },
    });

    for (const g of s.groups) {
      const group = await tx.group.create({
        data: {
          siteId: site.id,
          name: g.name,
          category: g.name,
          minBirthYear: g.minBirthYear,
          maxBirthYear: g.maxBirthYear,
          coachName: g.coachName,
          capacity: 25,
        },
        select: { id: true },
      });
      const schedules = new Map<Weekday, { id: string; start: string }>();
      for (const [weekday, start, end] of g.schedules) {
        const sch = await tx.groupSchedule.create({
          data: {
            groupId: group.id,
            weekday,
            startTime: time(start),
            endTime: time(end),
            location: 'Cancha principal',
          },
          select: { id: true },
        });
        schedules.set(weekday, { id: sch.id, start });
      }
      groupInfo.set(`${s.code}/${g.name}`, { id: group.id, schedules });
    }
  }

  const guardianIds = new Map<GuardianKey, string>();
  for (const [key, g] of Object.entries(DEMO_GUARDIANS) as Array<
    [GuardianKey, (typeof DEMO_GUARDIANS)[GuardianKey]]
  >) {
    // Rosa gets a portal account to exercise the GUARDIAN role.
    const user =
      key === 'rosa'
        ? await tx.user.create({
            data: {
              username: g.email,
              email: g.email,
              passwordHash,
              role: 'GUARDIAN',
              firstName: g.firstName,
              lastName: g.lastName,
              phone: g.phone,
              mustChangePassword: false,
            },
            select: { id: true },
          })
        : null;
    const guardian = await tx.guardian.create({
      data: {
        userId: user?.id ?? null,
        firstName: g.firstName,
        lastName: g.lastName,
        documentNumber: g.dni,
        phone: g.phone,
        email: g.email,
        dataConsentAt: now,
      },
      select: { id: true },
    });
    guardianIds.set(key, guardian.id);
  }

  return { siteIds, siteAdminIds, groupInfo, planIds, guardianIds };
}
