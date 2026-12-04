// B34 · Showcase students writer: student + guardian link, enrollment, charges, payments (one
// receipt per paid month; the first one also pays the enrollment fee), uniform and attendance.
import { addDays, day, limaInstant, money, type Weekday } from '../dates.js';
import { ENROLLMENT_FEE_CENTS } from '../demo-data.js';
import type { Tx } from '../types.js';
import { planAttendance } from './attendance.js';
import { planCycles, planUniform, UNIFORM_CENTS, UNIFORM_ITEMS } from './billing.js';
import type { ShowcaseCatalog } from './catalog.js';
import type { PlannedStudent } from './plan.js';
import type { Rng } from './random.js';

export interface StudentContext {
  today: string;
  now: Date;
  /** Group name -> cancelled session dates. */
  cancelled: Map<string, Set<string>>;
  /** Student index -> leave. */
  leaves: Map<number, { start: string; end: string; reason: string }>;
  /** Temporary receipt numbers (renumbered by date at the end, receipts.ts). */
  receipts: { next: number };
}

const METHODS = ['YAPE', 'YAPE', 'CASH', 'YAPE', 'CASH', 'PLIN', 'BANK_TRANSFER', 'CASH'] as const;

export async function writeShowcaseStudent(
  tx: Tx,
  rng: Rng,
  catalog: ShowcaseCatalog,
  st: PlannedStudent,
  ctx: StudentContext,
): Promise<{ enrollmentId: string; studentId: string }> {
  const site = catalog.sites.get(st.site);
  const group = catalog.groups.get(st.group);
  const guardian = catalog.guardianIds.get(st.guardian);
  if (!site || !group || !guardian) throw new Error(`showcase: inconsistent student ${st.dni}`);
  const withdrawn = st.endDate !== null;

  const student = await tx.student.create({
    data: {
      siteId: site.id,
      firstName: st.firstName,
      lastName: st.lastName,
      documentNumber: st.dni,
      birthDate: day(st.birthDate),
      enrollmentDate: day(st.startDate),
      status: withdrawn ? 'WITHDRAWN' : 'ACTIVE',
      leftAt: st.endDate ? limaInstant(st.endDate, '19:00') : null,
    },
    select: { id: true },
  });
  await tx.studentGuardian.create({
    data: {
      studentId: student.id,
      guardianId: guardian.id,
      relationship: guardian.relationship,
      isPrimary: true,
    },
  });

  const cycles = planCycles(rng, st, ctx.today);
  const enrollment = await tx.enrollment.create({
    data: {
      studentId: student.id,
      groupId: group.id,
      feePlanId: site.planId,
      discountAmount: money(st.discountCents),
      discountReason: st.discountReason,
      startDate: day(st.startDate),
      endDate: st.endDate ? day(st.endDate) : null,
      status: withdrawn ? 'ENDED' : 'ACTIVE',
      endedAt: st.endDate ? limaInstant(st.endDate, '19:00') : null,
      billingAnchorDate: day(st.startDate),
      billingPeriodsIssued: cycles.length,
    },
    select: { id: true },
  });

  const charge = async (data: {
    concept: 'MONTHLY_FEE' | 'ENROLLMENT_FEE' | 'UNIFORM';
    periodStart: string | null;
    periodEnd: string | null;
    description: string;
    amountCents: number;
    discountCents: number;
    dueDate: string;
    paid: boolean;
  }) => {
    const net = data.amountCents - data.discountCents;
    const row = await tx.charge.create({
      data: {
        studentId: student.id,
        siteId: site.id,
        enrollmentId: data.concept === 'UNIFORM' ? null : enrollment.id,
        concept: data.concept,
        periodStart: data.periodStart ? day(data.periodStart) : null,
        periodEnd: data.periodEnd ? day(data.periodEnd) : null,
        description: data.description,
        amount: money(data.amountCents),
        discount: money(data.discountCents),
        amountPaid: money(data.paid ? net : 0),
        dueDate: day(data.dueDate),
        status: data.paid ? 'PAID' : 'PENDING',
      },
      select: { id: true },
    });
    return { id: row.id, net };
  };
  const pay = async (paidOn: string, allocations: Array<{ id: string; net: number }>) => {
    const method = rng.pick(METHODS);
    ctx.receipts.next += 1;
    const paidAt = limaInstant(
      paidOn,
      `${rng.int(15, 19)}:${String(rng.int(0, 59)).padStart(2, '0')}`,
    );
    const payment = await tx.payment.create({
      data: {
        studentId: student.id,
        siteId: site.id,
        receiptNumber: `SHOWCASE-${ctx.receipts.next}`,
        amount: money(allocations.reduce((acc, a) => acc + a.net, 0)),
        method,
        operationNumber:
          method === 'CASH' ? null : `DEMO-${String(rng.int(1, 999_999)).padStart(6, '0')}`,
        paidAt:
          paidAt.getTime() > ctx.now.getTime() ? new Date(ctx.now.getTime() - 60_000) : paidAt,
        registeredById: site.adminId,
      },
      select: { id: true },
    });
    await tx.paymentAllocation.createMany({
      data: allocations.map((a) => ({
        paymentId: payment.id,
        chargeId: a.id,
        amount: money(a.net),
      })),
    });
  };

  const fee = await charge({
    concept: 'ENROLLMENT_FEE',
    periodStart: st.startDate,
    periodEnd: null,
    description: 'Matrícula',
    amountCents: ENROLLMENT_FEE_CENTS,
    discountCents: 0,
    dueDate: st.startDate,
    paid: true,
  });
  for (const [k, c] of cycles.entries()) {
    const month = await charge({
      concept: 'MONTHLY_FEE',
      periodStart: c.periodStart,
      periodEnd: c.periodEnd,
      description: `Mensualidad ${c.periodStart} al ${c.periodEnd}`,
      amountCents: site.feeCents,
      discountCents: st.discountCents,
      dueDate: c.dueDate,
      paid: c.paidOn !== null,
    });
    if (c.paidOn) await pay(c.paidOn, k === 0 ? [fee, month] : [month]);
  }

  const uniform = planUniform(rng, st, ctx.today);
  if (uniform) {
    const u = await charge({
      concept: 'UNIFORM',
      periodStart: null,
      periodEnd: null,
      description: UNIFORM_ITEMS,
      amountCents: UNIFORM_CENTS,
      discountCents: 0,
      dueDate: addDays(st.startDate, 7),
      paid: uniform.paidOn !== null,
    });
    if (uniform.paidOn) await pay(uniform.paidOn, [u]);
    if (uniform.deliveredOn) {
      await tx.uniformDelivery.create({
        data: {
          studentId: student.id,
          siteId: site.id,
          chargeId: u.id,
          deliveredOn: day(uniform.deliveredOn),
          items: UNIFORM_ITEMS,
          deliveredById: site.adminId,
        },
      });
    }
  }

  const schedules = new Map<Weekday, string>([...group.schedules].map(([w, s]) => [w, s.start]));
  const leave = ctx.leaves.get(st.index) ?? null;
  const rows = planAttendance(rng, st, cycles, {
    today: ctx.today,
    now: ctx.now,
    schedules,
    cancelled: ctx.cancelled.get(st.group) ?? new Set(),
    leave,
  });
  await tx.attendance.createMany({
    data: rows.map((r) => ({
      studentId: student.id,
      siteId: site.id,
      groupId: group.id,
      groupScheduleId: group.schedules.get(r.weekday)?.id ?? null,
      sessionDate: day(r.sessionDate),
      checkedInAt: r.checkedInAt,
      status: r.status,
      method: r.method,
      recordedById: site.adminId,
      hadOverdueDebt: r.hadOverdueDebt,
      notes: r.method === 'MANUAL' ? 'Olvidó su celular (demo)' : null,
    })),
  });
  return { enrollmentId: enrollment.id, studentId: student.id };
}
