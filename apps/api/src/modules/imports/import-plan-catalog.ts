import { findOverlaps, type ImportSheet, importKey, MAX_SCHEDULES_PER_GROUP } from '@alq/shared';
import type { IssueLog } from './import-cells.js';
import type { GroupRow, PlanRow, SiteRow, Slot } from './import-rows.js';
import { catalogKey, type SiteInfo, type Snapshot } from './import-snapshot.js';

/**
 * Sites, groups and fee plans of a load. Sites must exist; a group or plan of the file that is
 * not in the system is created (`create`), one that is reuses the existing row (`existingId`).
 * A bucket with any error is `invalid`: its students are skipped (GROUP_INVALID/PLAN_INVALID).
 */
export interface GroupPlan {
  key: string;
  siteId: string;
  invalid: boolean;
  existingId: string | null;
  create: {
    name: string;
    category: string | null;
    minBirthYear: number | null;
    maxBirthYear: number | null;
    coachName: string | null;
    capacity: number | null;
    schedules: Slot[];
  } | null;
  capacity: number | null;
  minBirthYear: number | null;
  maxBirthYear: number | null;
  /** Open enrollments (existing + planned in this load). */
  taken: number;
  rows: number[];
}

export interface FeePlanPlan {
  key: string;
  siteId: string;
  invalid: boolean;
  existingId: string | null;
  create: {
    name: string;
    amount: string;
    billingMode: 'CALENDAR_MONTH' | 'ENROLLMENT_CYCLE' | 'SESSION_PACKAGE';
    dueDay: number | null;
    description: string | null;
  } | null;
  amount: string;
  billingMode: string;
  dueDay: number | null;
}

/** Site of a row (by name or code); logs SITE_NOT_FOUND / SITE_NOT_ACTIVE on the Local column. */
export function siteOf(
  snap: Snapshot,
  log: IssueLog,
  sheet: ImportSheet,
  row: number,
  siteKey: string | null,
  column = 'Local',
): SiteInfo | null {
  if (siteKey === null) return null;
  const site = snap.sites.get(siteKey);
  if (!site) log.add(sheet, row, column, 'SITE_NOT_FOUND');
  else if (!site.active) log.add(sheet, row, column, 'SITE_NOT_ACTIVE');
  return site?.active ? site : null;
}

export function checkSiteRows(rows: SiteRow[], snap: Snapshot, log: IssueLog): number {
  let matched = 0;
  for (const r of rows) {
    if (siteOf(snap, log, 'Locales', r.row, r.siteKey, 'Nombre del local')) matched++;
  }
  return matched;
}

export function planGroups(rows: GroupRow[], snap: Snapshot, log: IssueLog) {
  const buckets = new Map<string, GroupPlan>();
  for (const r of rows) {
    const site = siteOf(snap, log, 'Grupos', r.row, r.siteKey);
    if (!site || r.name === null) continue;
    const key = catalogKey(site.id, importKey(r.name));
    let b = buckets.get(key);
    if (!b) {
      const existing = snap.groups.get(key);
      b = {
        key,
        siteId: site.id,
        invalid: false,
        existingId: existing && !existing.deleted ? existing.id : null,
        create: existing
          ? null
          : {
              name: r.name,
              category: null,
              minBirthYear: null,
              maxBirthYear: null,
              coachName: null,
              capacity: null,
              schedules: [],
            },
        capacity: existing?.capacity ?? null,
        minBirthYear: existing?.minBirthYear ?? null,
        maxBirthYear: existing?.maxBirthYear ?? null,
        taken: existing?.openEnrollments ?? 0,
        rows: [],
      };
      if (existing?.deleted) log.add('Grupos', r.row, 'Nombre del grupo', 'GROUP_NAME_TAKEN');
      else if (existing && !existing.active)
        log.add('Grupos', r.row, 'Nombre del grupo', 'GROUP_NOT_ACTIVE');
      else if (existing) log.add('Grupos', r.row, 'Nombre del grupo', 'GROUP_EXISTS', 'warning');
      if (existing && (existing.deleted || !existing.active)) b.invalid = true;
      buckets.set(key, b);
    }
    b.rows.push(r.row);
    if (!r.ok) b.invalid = true;
    const c = b.create;
    if (!c) continue;
    c.category ??= r.category;
    c.minBirthYear ??= r.minYear;
    c.maxBirthYear ??= r.maxYear;
    c.coachName ??= r.coach;
    c.capacity ??= r.capacity;
    for (const slot of r.slots) {
      c.schedules.push(slot);
      if (findOverlaps(c.schedules).length > 0) {
        log.add('Grupos', r.row, 'Hora inicio', 'SCHEDULE_OVERLAP');
        c.schedules.pop();
        b.invalid = true;
      }
    }
    if (c.schedules.length > MAX_SCHEDULES_PER_GROUP) {
      log.add('Grupos', r.row, 'Día', 'SCHEDULE_LIMIT');
      b.invalid = true;
    }
    b.capacity = c.capacity;
    b.minBirthYear = c.minBirthYear;
    b.maxBirthYear = c.maxBirthYear;
  }
  for (const b of buckets.values()) {
    const c = b.create;
    if (
      c &&
      c.minBirthYear !== null &&
      c.maxBirthYear !== null &&
      c.minBirthYear > c.maxBirthYear
    ) {
      log.add('Grupos', b.rows[0] ?? null, 'Año de nacimiento desde', 'BIRTH_YEARS_ORDER');
      b.invalid = true;
    }
  }
  return buckets;
}

export function planFeePlans(rows: PlanRow[], snap: Snapshot, log: IssueLog) {
  const buckets = new Map<string, FeePlanPlan>();
  const firstRow = new Map<string, number>();
  for (const r of rows) {
    const site = siteOf(snap, log, 'Planes', r.row, r.siteKey);
    if (!site || r.name === null) continue;
    const key = catalogKey(site.id, importKey(r.name));
    const prior = buckets.get(key);
    if (prior) {
      log.add('Planes', r.row, 'Nombre del plan', 'DUPLICATE_IN_FILE');
      log.add('Planes', firstRow.get(key) ?? null, 'Nombre del plan', 'DUPLICATE_IN_FILE');
      prior.invalid = true;
      continue;
    }
    firstRow.set(key, r.row);
    const existing = snap.plans.get(key);
    if (existing && !existing.active)
      log.add('Planes', r.row, 'Nombre del plan', 'PLAN_NOT_ACTIVE');
    else if (existing) log.add('Planes', r.row, 'Nombre del plan', 'PLAN_EXISTS', 'warning');
    buckets.set(key, {
      key,
      siteId: site.id,
      invalid: !r.ok || (existing !== undefined && !existing.active),
      existingId: existing?.id ?? null,
      create:
        existing || !r.amount || !r.mode
          ? null
          : {
              name: r.name,
              amount: r.amount,
              billingMode: r.mode,
              dueDay: r.dueDay,
              description: r.description,
            },
      amount: existing?.amount ?? r.amount ?? '0.00',
      billingMode: existing?.billingMode ?? r.mode ?? 'ENROLLMENT_CYCLE',
      dueDay: existing ? existing.dueDay : r.dueDay,
    });
  }
  return buckets;
}
