import type { ParsedFile } from './import-file.js';
import { planGuardians, planStudents } from './import-plan.js';
import { checkSiteRows, planFeePlans, planGroups } from './import-plan-catalog.js';
import type { Snapshot } from './import-snapshot.js';
import type { ImportPlan } from './import-summary.js';

/**
 * File + what the system holds → the plan of the load (pure: no database access). Sites first,
 * then groups and plans (students depend on them), guardians, and the students family by family.
 */
export function buildPlan(file: ParsedFile, snap: Snapshot, today: string): ImportPlan {
  const log = file.log;
  const sitesMatched = checkSiteRows(file.sites, snap, log);
  const groups = planGroups(file.groups, snap, log);
  const plans = planFeePlans(file.plans, snap, log);
  const guardians = planGuardians(file.guardians, snap, log);
  const students = planStudents(file.students, { snap, log, today, groups, plans, guardians });
  return { file, sitesMatched, groups, plans, guardians, students };
}

/** Document numbers to look up in the database before planning. */
export function documentsOf(file: ParsedFile): { guardians: string[]; students: string[] } {
  const guardians = new Set<string>();
  for (const g of file.guardians) if (g.doc) guardians.add(g.doc);
  for (const s of file.students) for (const l of s.guardians) guardians.add(l.doc);
  const students = new Set<string>();
  for (const s of file.students) if (s.doc) students.add(s.doc);
  return { guardians: [...guardians], students: [...students] };
}
