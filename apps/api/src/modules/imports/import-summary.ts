import {
  centsToMoney,
  IMPORT_MAX_ISSUES,
  type ImportIssue,
  type ImportPreviewDto,
  type ImportSummary,
  moneyToCents,
} from '@alq/shared';
import type { ParsedFile } from './import-file.js';
import type { GuardianPlan, StudentPlan } from './import-plan.js';
import type { FeePlanPlan, GroupPlan } from './import-plan-catalog.js';

/** The whole plan of a load: what the preview shows and what the load writes. */
export interface ImportPlan {
  file: ParsedFile;
  sitesMatched: number;
  groups: Map<string, GroupPlan>;
  plans: Map<string, FeePlanPlan>;
  guardians: Map<string, GuardianPlan | 'invalid'>;
  students: StudentPlan[];
}

/** Groups and plans to create: those of the file without errors and not in the system. */
export const groupsToCreate = (p: ImportPlan) =>
  [...p.groups.values()].filter((g) => g.create !== null && !g.invalid);
export const plansToCreate = (p: ImportPlan) =>
  [...p.plans.values()].filter((f) => f.create !== null && !f.invalid);
/** New guardians: of the file, valid, not in the system and with at least one child loaded. */
export const guardiansToCreate = (p: ImportPlan) =>
  [...p.guardians.values()].filter(
    (g): g is GuardianPlan => g !== 'invalid' && g.existingId === null && g.used,
  );

const skippedRows = (issues: ImportIssue[], sheet: ImportIssue['sheet']) =>
  new Set(issues.filter((i) => i.sheet === sheet && i.level === 'error').map((i) => i.row)).size;

export function summarize(p: ImportPlan): ImportSummary {
  const { file } = p;
  const issues = file.log.list;
  const fileGroups = [...p.groups.values()].filter((g) => g.rows.length > 0);
  const debts = p.students.filter((s) => s.row.debt !== null);
  const newGuardians = guardiansToCreate(p);
  const fileGuardians = [...p.guardians.values()].filter((g) => g === 'invalid' || g.row);
  const studentsExisting = issues.filter((i) => i.code === 'STUDENT_EXISTS').length;
  return {
    sites: {
      rows: file.sites.length,
      matched: p.sitesMatched,
      skipped: file.sites.length - p.sitesMatched,
    },
    groups: {
      rows: file.groups.length,
      created: groupsToCreate(p).length,
      existing: fileGroups.filter((g) => g.existingId !== null && !g.invalid).length,
      skipped: fileGroups.filter((g) => g.invalid).length,
      schedules: groupsToCreate(p).reduce((n, g) => n + (g.create?.schedules.length ?? 0), 0),
    },
    feePlans: {
      rows: file.plans.length,
      created: plansToCreate(p).length,
      existing: [...p.plans.values()].filter((f) => f.existingId !== null && !f.invalid).length,
      skipped: skippedRows(issues, 'Planes'),
    },
    guardians: {
      rows: file.guardians.length,
      created: newGuardians.length,
      existing: fileGuardians.filter((g) => g !== 'invalid' && g.existingId !== null).length,
      skipped: fileGuardians.filter((g) => g === 'invalid' || (g.existingId === null && !g.used))
        .length,
      consentPending: newGuardians.filter((g) => g.row && !g.row.dataConsent).length,
    },
    students: {
      rows: file.students.length,
      created: p.students.length,
      existing: studentsExisting,
      skipped: file.students.length - p.students.length - studentsExisting,
    },
    enrollments: p.students.length,
    debts: {
      count: debts.length,
      amount: centsToMoney(debts.reduce((n, s) => n + moneyToCents(s.row.debt ?? '0'), 0)),
    },
    uniformDeliveries: p.students.filter((s) => s.row.uniform).length,
    errors: file.log.count('error'),
    warnings: file.log.count('warning'),
  };
}

const ORDER = ['Locales', 'Grupos', 'Planes', 'Apoderados', 'Alumnos'];

export function sortedIssues(issues: ImportIssue[]): ImportIssue[] {
  return [...issues].sort(
    (a, b) =>
      ORDER.indexOf(a.sheet) - ORDER.indexOf(b.sheet) ||
      (a.row ?? 0) - (b.row ?? 0) ||
      (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1),
  );
}

export function toPreview(p: ImportPlan, fileName: string): ImportPreviewDto {
  const issues = sortedIssues(p.file.log.list);
  return {
    fileName,
    sha256: p.file.sha256,
    summary: summarize(p),
    issues: issues.slice(0, IMPORT_MAX_ISSUES),
    issuesTruncated: issues.length > IMPORT_MAX_ISSUES,
  };
}

/** Something would be written (a new student, group or plan). */
export const hasWork = (p: ImportPlan) =>
  p.students.length > 0 || groupsToCreate(p).length > 0 || plansToCreate(p).length > 0;
