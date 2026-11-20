import { billingHorizon, issuePeriods, lockBilling } from '../billing/billing.db.js';
import { toDbTime } from '../groups/catalog.db.js';
import type { Tx } from '../people/people.db.js';
import { toDbDate } from '../people/people.mapper.js';
import {
  groupsToCreate,
  guardiansToCreate,
  type ImportPlan,
  plansToCreate,
} from './import-summary.js';

/** Description of the "Deuda pendiente hoy" charge (concept OTHER). */
export const DEBT_DESCRIPTION = 'Saldo pendiente anterior al sistema';
/** Items of the uniform delivery recorded for "Uniforme entregado = Sí". */
export const UNIFORM_ITEMS = 'Entregado antes del sistema';

export interface CreatedIds {
  groups: string[];
  feePlans: string[];
  guardians: string[];
  students: string[];
  enrollments: string[];
  charges: string[];
}

/**
 * Writes a plan inside the load transaction. Bulk inserts where nothing depends on the row
 * (people, links, debts, uniforms); enrollments one by one because each issues its monthly
 * charges (B10 `issuePeriods`, after `lockBilling` of the student, hard rule 3).
 */
export async function applyPlan(
  tx: Tx,
  plan: ImportPlan,
  opts: { userId: string; now: Date; today: string; reminderDays: ReadonlyMap<string, number> },
): Promise<CreatedIds> {
  const ids: CreatedIds = {
    groups: [],
    feePlans: [],
    guardians: [],
    students: [],
    enrollments: [],
    charges: [],
  };
  const groupIds = new Map<string, string>();
  for (const g of groupsToCreate(plan)) {
    const c = g.create;
    if (!c) continue;
    const row = await tx.group.create({
      data: {
        siteId: g.siteId,
        name: c.name,
        category: c.category,
        minBirthYear: c.minBirthYear,
        maxBirthYear: c.maxBirthYear,
        coachName: c.coachName,
        capacity: c.capacity,
        schedules: {
          create: c.schedules.map((s) => ({
            weekday: s.weekday,
            startTime: toDbTime(s.startTime),
            endTime: toDbTime(s.endTime),
            location: s.location,
          })),
        },
      },
      select: { id: true },
    });
    groupIds.set(g.key, row.id);
    ids.groups.push(row.id);
  }
  const planIds = new Map<string, string>();
  for (const f of plansToCreate(plan)) {
    const c = f.create;
    if (!c) continue;
    const row = await tx.feePlan.create({
      data: {
        siteId: f.siteId,
        name: c.name,
        amount: c.amount,
        billingMode: c.billingMode,
        dueDay: c.dueDay,
        cycleDays: null,
        description: c.description,
      },
      select: { id: true },
    });
    planIds.set(f.key, row.id);
    ids.feePlans.push(row.id);
  }

  const newGuardians = guardiansToCreate(plan).flatMap((g) => (g.row ? [g.row] : []));
  const guardianRows = await tx.guardian.createManyAndReturn({
    data: newGuardians.map((g) => ({
      firstName: g.firstName ?? '',
      lastName: g.lastName ?? '',
      documentType: g.docType,
      documentNumber: g.doc ?? '',
      phone: g.phone ?? '',
      email: g.email ?? '',
      address: g.address,
      notifyByEmail: g.notify,
      dataConsentAt: g.dataConsent ? opts.now : null,
      imageConsentAt: g.imageConsent ? opts.now : null,
    })),
    select: { id: true, documentNumber: true },
  });
  const guardianIds = new Map(guardianRows.map((g) => [g.documentNumber, g.id]));
  ids.guardians = guardianRows.map((g) => g.id);

  const studentRows = await tx.student.createManyAndReturn({
    data: plan.students.map((s) => ({
      siteId: s.siteId,
      firstName: s.row.firstName,
      lastName: s.row.lastName,
      documentType: s.row.docType,
      documentNumber: s.row.doc,
      birthDate: toDbDate(s.row.birthDate ?? ''),
      enrollmentDate: toDbDate(s.startDate),
      notes: s.row.notes,
    })),
    select: { id: true, documentNumber: true },
  });
  const studentIds = new Map(studentRows.map((s) => [s.documentNumber, s.id]));
  ids.students = studentRows.map((s) => s.id);
  const studentId = (doc: string) => studentIds.get(doc) as string;

  await tx.studentGuardian.createMany({
    data: plan.students.flatMap((s) =>
      s.links.map((l) => ({
        studentId: studentId(s.row.doc),
        guardianId: (l.guardian.existingId ?? guardianIds.get(l.guardian.doc)) as string,
        relationship: l.relationship,
        isPrimary: l.primary,
        receivesNotifications: true,
      })),
    ),
  });

  for (const s of plan.students) {
    const id = studentId(s.row.doc);
    const e = await tx.enrollment.create({
      data: {
        studentId: id,
        groupId: (s.group.existingId ?? groupIds.get(s.group.key)) as string,
        feePlanId: s.plan ? (s.plan.existingId ?? planIds.get(s.plan.key) ?? null) : null,
        discountAmount: s.row.discount ?? '0',
        discountPercent: 0,
        discountReason: s.row.discount ? s.row.discountReason : null,
        startDate: toDbDate(s.startDate),
        billingAnchorDate: toDbDate(s.anchor),
      },
      select: { id: true },
    });
    ids.enrollments.push(e.id);
    if (!s.plan) continue;
    await lockBilling(tx, id);
    const until = billingHorizon(opts.today, opts.reminderDays.get(s.siteId) ?? 0);
    ids.charges.push(...(await issuePeriods(tx, e.id, { until })));
  }

  const debts = plan.students.filter((s) => s.row.debt !== null);
  for (const s of debts) await lockBilling(tx, studentId(s.row.doc));
  const debtRows = await tx.charge.createManyAndReturn({
    data: debts.map((s) => ({
      studentId: studentId(s.row.doc),
      siteId: s.siteId,
      concept: 'OTHER' as const,
      description: DEBT_DESCRIPTION,
      amount: s.row.debt ?? '0',
      dueDate: toDbDate(opts.today),
      createdById: opts.userId,
    })),
    select: { id: true },
  });
  ids.charges.push(...debtRows.map((c) => c.id));

  await tx.uniformDelivery.createMany({
    data: plan.students
      .filter((s) => s.row.uniform)
      .map((s) => ({
        studentId: studentId(s.row.doc),
        siteId: s.siteId,
        deliveredOn: toDbDate(opts.today),
        items: UNIFORM_ITEMS,
        deliveredById: opts.userId,
      })),
  });
  return ids;
}
