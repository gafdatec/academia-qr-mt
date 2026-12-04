// B34 · Showcase catalog writer: the new site (LIM-03) with its admin and fee plan, the seven
// showcase groups (also in the base sites LIM-01 and LIM-02) and the families.
import { money, time, type Weekday } from '../dates.js';
import type { Tx } from '../types.js';
import { SHOWCASE_GROUPS, SHOWCASE_SITE, type ShowcasePlan, type SiteCode } from './plan.js';

export interface SiteInfo {
  id: string;
  adminId: string;
  planId: string;
  feeCents: number;
}
export interface GroupRow {
  id: string;
  siteCode: SiteCode;
  schedules: Map<Weekday, { id: string; start: string }>;
}
export interface ShowcaseCatalog {
  sites: Map<SiteCode, SiteInfo>;
  groups: Map<string, GroupRow>;
  guardianIds: Map<number, { id: string; relationship: 'MOTHER' | 'FATHER' }>;
}

const REGULAR_PLAN = 'Mensualidad regular';

async function baseSite(tx: Tx, code: 'LIM-01' | 'LIM-02'): Promise<SiteInfo> {
  const site = await tx.site.findUnique({ where: { code }, select: { id: true } });
  const plan = site
    ? await tx.feePlan.findUnique({
        where: { siteId_name: { siteId: site.id, name: REGULAR_PLAN } },
        select: { id: true, amount: true },
      })
    : null;
  const admin = site
    ? await tx.userSite.findFirst({
        where: { siteId: site.id, user: { role: 'SITE_ADMIN' } },
        select: { userId: true },
      })
    : null;
  if (!site || !plan || !admin) throw new Error(`showcase: base demo site ${code} is missing`);
  return {
    id: site.id,
    adminId: admin.userId,
    planId: plan.id,
    feeCents: Math.round(Number(plan.amount) * 100),
  };
}

async function newSite(tx: Tx, passwordHash: string): Promise<SiteInfo> {
  const s = SHOWCASE_SITE;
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
      paymentGraceDays: 3,
    },
    select: { id: true },
  });
  const admin = await tx.user.create({
    data: {
      username: s.admin.email,
      email: s.admin.email,
      passwordHash,
      role: 'SITE_ADMIN',
      firstName: s.admin.firstName,
      lastName: s.admin.lastName,
      mustChangePassword: false,
    },
    select: { id: true },
  });
  await tx.userSite.create({ data: { userId: admin.id, siteId: site.id } });
  const plan = await tx.feePlan.create({
    data: {
      siteId: site.id,
      name: REGULAR_PLAN,
      amount: money(s.feeCents),
      billingMode: 'ENROLLMENT_CYCLE',
      description: 'Plan de demostración: mensualidad del mismo día de inscripción cada mes',
    },
    select: { id: true },
  });
  return { id: site.id, adminId: admin.id, planId: plan.id, feeCents: s.feeCents };
}

export async function writeShowcaseCatalog(
  tx: Tx,
  plan: ShowcasePlan,
  passwordHash: string,
  today: string,
  now: Date,
): Promise<ShowcaseCatalog> {
  const sites = new Map<SiteCode, SiteInfo>([
    ['LIM-01', await baseSite(tx, 'LIM-01')],
    ['LIM-02', await baseSite(tx, 'LIM-02')],
    ['LIM-03', await newSite(tx, passwordHash)],
  ]);
  const year = Number(today.slice(0, 4));
  const groups = new Map<string, GroupRow>();
  for (const g of SHOWCASE_GROUPS) {
    const site = sites.get(g.site);
    if (!site) throw new Error(`showcase: unknown site ${g.site}`);
    const group = await tx.group.create({
      data: {
        siteId: site.id,
        name: g.name,
        category: g.name,
        minBirthYear: year - g.ages[1] - 1,
        maxBirthYear: year - g.ages[0],
        coachName: g.coachName,
        capacity: g.capacity,
      },
      select: { id: true },
    });
    const schedules = new Map<Weekday, { id: string; start: string }>();
    for (const [weekday, start, end] of g.schedules) {
      const row = await tx.groupSchedule.create({
        data: {
          groupId: group.id,
          weekday,
          startTime: time(start),
          endTime: time(end),
          location: 'Cancha principal',
        },
        select: { id: true },
      });
      schedules.set(weekday, { id: row.id, start });
    }
    groups.set(g.name, { id: group.id, siteCode: g.site, schedules });
  }

  const guardianIds: ShowcaseCatalog['guardianIds'] = new Map();
  for (const g of plan.guardians) {
    const row = await tx.guardian.create({
      data: {
        firstName: g.firstName,
        lastName: g.lastName,
        documentNumber: g.dni,
        phone: g.phone,
        email: g.email,
        dataConsentAt: now,
      },
      select: { id: true },
    });
    guardianIds.set(g.index, { id: row.id, relationship: g.relationship });
  }
  return { sites, groups, guardianIds };
}
