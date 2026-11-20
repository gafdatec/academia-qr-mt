import {
  addDaysIso,
  addMonthsClamped,
  type GuardianRelationshipName,
  type ImportIssueCode,
  MAX_ANCHOR_DAYS,
  MAX_START_DAYS_AHEAD,
  moneyToCents,
} from '@alq/shared';
import type { IssueLog } from './import-cells.js';
import { type FeePlanPlan, type GroupPlan, siteOf } from './import-plan-catalog.js';
import type { GuardianRow, StudentRow } from './import-rows.js';
import { catalogKey, type Snapshot } from './import-snapshot.js';

/** A guardian to link: one of the file (created when `existingId` is null) or of the system. */
export interface GuardianPlan {
  doc: string;
  existingId: string | null;
  row: GuardianRow | null;
  used: boolean;
}

export interface StudentPlan {
  row: StudentRow & { firstName: string; lastName: string; doc: string };
  siteId: string;
  group: GroupPlan;
  plan: FeePlanPlan | null;
  startDate: string;
  anchor: string;
  links: Array<{
    guardian: GuardianPlan;
    relationship: GuardianRelationshipName;
    primary: boolean;
  }>;
  outOfCategory: boolean;
}

/** Guardians of the file by document number; duplicates and people deleted are errors. */
export function planGuardians(rows: GuardianRow[], snap: Snapshot, log: IssueLog) {
  const byDoc = new Map<string, GuardianRow[]>();
  for (const r of rows) if (r.doc) byDoc.set(r.doc, [...(byDoc.get(r.doc) ?? []), r]);
  const out = new Map<string, GuardianPlan | 'invalid'>();
  for (const [doc, same] of byDoc) {
    if (same.length > 1) {
      for (const r of same) log.add('Apoderados', r.row, 'N° de documento', 'DUPLICATE_IN_FILE');
      out.set(doc, 'invalid');
      continue;
    }
    const r = same[0] as GuardianRow;
    const inDb = snap.guardians.get(doc) ?? [];
    const live = inDb.find((g) => !g.deleted);
    if (!live && inDb.length > 0)
      log.add('Apoderados', r.row, 'N° de documento', 'GUARDIAN_DELETED');
    else if (live) log.add('Apoderados', r.row, 'N° de documento', 'GUARDIAN_EXISTS', 'warning');
    const invalid = !r.ok || (!live && inDb.length > 0);
    out.set(doc, invalid ? 'invalid' : { doc, existingId: live?.id ?? null, row: r, used: false });
  }
  return out;
}

/** Next due date of the cycle when the client left "Fecha del próximo pago" empty. */
function assumedAnchor(plan: FeePlanPlan, enrollmentDate: string, today: string): string {
  if (plan.billingMode !== 'ENROLLMENT_CYCLE') {
    return addMonthsClamped(`${today.slice(0, 8)}01`, 1); // the 1st of next month
  }
  let k = 0;
  while (addMonthsClamped(enrollmentDate, k) < today) k++;
  return addMonthsClamped(enrollmentDate, k);
}

interface PlanContext {
  snap: Snapshot;
  log: IssueLog;
  today: string;
  groups: Map<string, GroupPlan>;
  plans: Map<string, FeePlanPlan>;
  guardians: Map<string, GuardianPlan | 'invalid'>;
}

function groupFor(ctx: PlanContext, siteId: string, nameKey: string): GroupPlan | ImportIssueCode {
  const key = catalogKey(siteId, nameKey);
  const fromFile = ctx.groups.get(key);
  if (fromFile) return fromFile.invalid ? 'GROUP_INVALID' : fromFile;
  const g = ctx.snap.groups.get(key);
  if (!g || g.deleted) return 'GROUP_NOT_FOUND';
  if (!g.active) return 'GROUP_NOT_ACTIVE';
  const plan: GroupPlan = {
    key,
    siteId,
    invalid: false,
    existingId: g.id,
    create: null,
    capacity: g.capacity,
    minBirthYear: g.minBirthYear,
    maxBirthYear: g.maxBirthYear,
    taken: g.openEnrollments,
    rows: [],
  };
  ctx.groups.set(key, plan); // shared counter for the capacity of the next students
  return plan;
}

function feePlanFor(
  ctx: PlanContext,
  siteId: string,
  nameKey: string,
): FeePlanPlan | ImportIssueCode {
  const key = catalogKey(siteId, nameKey);
  const fromFile = ctx.plans.get(key);
  if (fromFile) return fromFile.invalid ? 'PLAN_INVALID' : fromFile;
  const p = ctx.snap.plans.get(key);
  if (!p) return 'PLAN_NOT_FOUND';
  if (!p.active) return 'PLAN_NOT_ACTIVE';
  return {
    key,
    siteId,
    invalid: false,
    existingId: p.id,
    create: null,
    amount: p.amount,
    billingMode: p.billingMode,
    dueDay: p.dueDay,
  };
}

function guardianFor(ctx: PlanContext, doc: string): GuardianPlan | ImportIssueCode {
  const fromFile = ctx.guardians.get(doc);
  if (fromFile === 'invalid') return 'GUARDIAN_INVALID';
  if (fromFile) return fromFile;
  const inDb = ctx.snap.guardians.get(doc) ?? [];
  const live = inDb.find((g) => !g.deleted);
  if (!live) return 'GUARDIAN_NOT_FOUND';
  const plan: GuardianPlan = { doc, existingId: live.id, row: null, used: false };
  ctx.guardians.set(doc, plan);
  return plan;
}

const COLUMN = {
  guardian1: 'DNI apoderado principal',
  guardian2: 'DNI segundo apoderado',
} as const;

/** One student row → its plan, or null (skipped: an error, or already in the system). */
function planStudent(ctx: PlanContext, s: StudentRow, duplicated: boolean): StudentPlan | null {
  const { log, today } = ctx;
  const add = (column: string | null, code: ImportIssueCode, level?: 'warning') =>
    log.add('Alumnos', s.row, column, code, level);
  const site = siteOf(ctx.snap, log, 'Alumnos', s.row, s.siteKey);
  if (duplicated) add('N° de documento', 'DUPLICATE_IN_FILE');
  const { firstName, lastName, doc, birthDate, enrollmentDate, groupKey } = s;
  if (!s.ok || !site || duplicated || !firstName || !lastName || !doc) return null;
  if (!birthDate || !enrollmentDate || !groupKey) return null;
  const inDb = ctx.snap.students.get(doc) ?? [];
  if (inDb.some((p) => !p.deleted)) {
    add('N° de documento', 'STUDENT_EXISTS', 'warning');
    return null;
  }
  let failed = false;
  const fail = (column: string | null, code: ImportIssueCode) => {
    add(column, code);
    failed = true;
  };
  if (inDb.length > 0) fail('N° de documento', 'STUDENT_DELETED');
  if (birthDate < '1950-01-01') fail('Fecha de nacimiento', 'INVALID_DATE');
  else if (birthDate >= enrollmentDate) fail('Fecha de nacimiento', 'BIRTH_AFTER_ENROLLMENT');
  if (enrollmentDate < '2000-01-01' || enrollmentDate > addDaysIso(today, MAX_START_DAYS_AHEAD)) {
    fail('Fecha de inscripción', 'ENROLLMENT_DATE_RANGE');
  }
  const group = groupFor(ctx, site.id, groupKey);
  if (typeof group === 'string') fail('Grupo', group);
  const plan = s.planKey === null ? null : feePlanFor(ctx, site.id, s.planKey);
  if (typeof plan === 'string') fail('Plan de cuota', plan);
  if (s.discount !== null && (plan === null || s.discountReason === null)) {
    fail('Descuento S/', 'DISCOUNT_INCOMPLETE');
  } else if (s.discount !== null && plan && typeof plan !== 'string') {
    if (moneyToCents(s.discount) > moneyToCents(plan.amount))
      fail('Descuento S/', 'DISCOUNT_TOO_HIGH');
  }
  const startDate = enrollmentDate;
  let anchor = startDate;
  if (plan && typeof plan !== 'string') {
    if (s.nextPayment !== null) {
      if (s.nextPayment < today || s.nextPayment < startDate) {
        fail('Fecha del próximo pago', 'NEXT_PAYMENT_PAST');
      } else if (s.nextPayment > addDaysIso(today, MAX_ANCHOR_DAYS)) {
        fail('Fecha del próximo pago', 'NEXT_PAYMENT_TOO_FAR');
      }
      anchor = s.nextPayment;
    } else {
      anchor = assumedAnchor(plan, enrollmentDate, today);
      if (anchor < startDate) anchor = startDate;
      add('Fecha del próximo pago', 'NEXT_PAYMENT_ASSUMED', 'warning');
    }
  } else if (plan === null) {
    add('Plan de cuota', 'NO_PLAN', 'warning');
  }
  const links: StudentPlan['links'] = [];
  for (const link of s.guardians) {
    const g = guardianFor(ctx, link.doc);
    if (typeof g === 'string') fail(COLUMN[link.column], g);
    else
      links.push({
        guardian: g,
        relationship: link.relationship,
        primary: link.column === 'guardian1',
      });
  }
  if (failed || typeof group === 'string' || typeof plan === 'string' || links.length === 0)
    return null;
  if (group.capacity !== null && group.taken >= group.capacity) {
    add('Grupo', 'GROUP_FULL');
    return null;
  }
  group.taken++;
  for (const l of links) l.guardian.used = true;
  const year = Number(birthDate.slice(0, 4));
  const outOfCategory =
    (group.minBirthYear !== null && year < group.minBirthYear) ||
    (group.maxBirthYear !== null && year > group.maxBirthYear);
  if (outOfCategory) add('Grupo', 'OUT_OF_CATEGORY', 'warning');
  return {
    row: { ...s, firstName, lastName, doc },
    siteId: site.id,
    group,
    plan,
    startDate,
    anchor,
    links,
    outOfCategory,
  };
}

export function planStudents(rows: StudentRow[], ctx: PlanContext): StudentPlan[] {
  const count = new Map<string, number>();
  for (const r of rows) if (r.doc) count.set(r.doc, (count.get(r.doc) ?? 0) + 1);
  const out: StudentPlan[] = [];
  for (const r of rows) {
    const p = planStudent(ctx, r, r.doc !== null && (count.get(r.doc) ?? 0) > 1);
    if (p) out.push(p);
  }
  for (const g of ctx.guardians.values()) {
    if (g !== 'invalid' && g.row && !g.used && g.existingId === null) {
      ctx.log.add('Apoderados', g.row.row, null, 'GUARDIAN_WITHOUT_CHILDREN', 'warning');
    }
  }
  return out;
}

export type { PlanContext };
