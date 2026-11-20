// B2 · Demo students: guardian links, enrollment, charges + payments, attendances.
import { addDays, addMonthsClamped, day, limaInstant, money, WEEKDAYS } from './dates.js';
import type { DemoCatalog } from './demo-catalog.js';
import {
  ATTENDANCE_WINDOW_DAYS,
  BILLING_HORIZON_DAYS,
  DEMO_STUDENTS,
  ENROLLMENT_FEE_CENTS,
  MONTHLY_FEE_CENTS,
  PARTIAL_PAYMENT_CENTS,
  PAYMENT_METHODS,
} from './demo-data.js';
import type { Tx } from './types.js';

/** Creates the demo students and returns the last receipt number used per site code. */
export async function seedStudents(
  tx: Tx,
  catalog: DemoCatalog,
  passwordHash: string,
  today: string,
  now: Date,
): Promise<Map<string, number>> {
  const { siteIds, siteAdminIds, groupInfo, planIds, guardianIds } = catalog;
  const receiptCounters = new Map<string, number>();
  let methodIdx = 0;
  const nextReceipt = (siteCode: string): string => {
    const n = (receiptCounters.get(siteCode) ?? 0) + 1;
    receiptCounters.set(siteCode, n);
    return `${siteCode}-${String(n).padStart(6, '0')}`;
  };
  const paidAtFor = (isoDate: string): Date => {
    const t = limaInstant(isoDate, '17:30');
    return t.getTime() > now.getTime() ? new Date(now.getTime() - 3_600_000) : t;
  };

  for (const st of DEMO_STUDENTS) {
    const siteId = siteIds.get(st.site);
    const group = groupInfo.get(`${st.site}/${st.group}`);
    const planId = planIds.get(st.site);
    const adminId = siteAdminIds.get(st.site);
    if (!siteId || !group || !planId || !adminId)
      throw new Error(`seed: inconsistent demo data for ${st.dni}`);

    const startDate = addDays(today, st.startOffset);
    // Mateo gets a STUDENT portal account (username = document number).
    const studentUser =
      st.dni === '70000001'
        ? await tx.user.create({
            data: {
              username: st.dni,
              passwordHash,
              role: 'STUDENT',
              firstName: st.firstName,
              lastName: st.lastName,
              mustChangePassword: false,
            },
            select: { id: true },
          })
        : null;

    const student = await tx.student.create({
      data: {
        userId: studentUser?.id ?? null,
        siteId,
        firstName: st.firstName,
        lastName: st.lastName,
        documentNumber: st.dni,
        birthDate: day(st.birthDate),
        enrollmentDate: day(startDate),
      },
      select: { id: true },
    });
    for (const g of st.guardians) {
      const guardianId = guardianIds.get(g.key);
      if (!guardianId) throw new Error(`seed: unknown guardian ${g.key}`);
      await tx.studentGuardian.create({
        data: {
          studentId: student.id,
          guardianId,
          relationship: g.relationship,
          isPrimary: g.isPrimary,
        },
      });
    }

    // --- Charges (B10 rule): enrollment fee + one MONTHLY_FEE per monthly period anchored to
    // the start day, issued up to BILLING_HORIZON_DAYS ahead (like the billing cron) ---
    const horizon = addDays(today, BILLING_HORIZON_DAYS);
    let cycles = 0;
    while (addMonthsClamped(startDate, cycles) <= horizon) cycles++;

    const enrollment = await tx.enrollment.create({
      data: {
        studentId: student.id,
        groupId: group.id,
        feePlanId: planId,
        discountAmount: money(st.discountCents),
        discountReason: st.discountCents > 0 ? 'Beca deportiva (demo)' : null,
        startDate: day(startDate),
        billingAnchorDate: day(startDate),
        billingPeriodsIssued: cycles,
      },
      select: { id: true },
    });

    const netMonthly = MONTHLY_FEE_CENTS - st.discountCents;

    const createCharge = async (data: {
      concept: 'MONTHLY_FEE' | 'ENROLLMENT_FEE';
      periodStart: string;
      periodEnd: string | null;
      description: string;
      amountCents: number;
      discountCents: number;
      dueDate: string;
      paidCents: number;
    }) => {
      const net = data.amountCents - data.discountCents;
      const status =
        data.paidCents >= net ? 'PAID' : data.paidCents > 0 ? 'PARTIALLY_PAID' : 'PENDING';
      return tx.charge.create({
        data: {
          studentId: student.id,
          siteId,
          enrollmentId: enrollment.id,
          concept: data.concept,
          periodStart: day(data.periodStart),
          periodEnd: data.periodEnd ? day(data.periodEnd) : null,
          description: data.description,
          amount: money(data.amountCents),
          discount: money(data.discountCents),
          amountPaid: money(data.paidCents),
          dueDate: day(data.dueDate),
          status,
        },
        select: { id: true },
      });
    };
    const pay = async (paidOn: string, allocations: Array<{ chargeId: string; cents: number }>) => {
      const method = PAYMENT_METHODS[methodIdx++ % PAYMENT_METHODS.length] ?? 'CASH';
      const total = allocations.reduce((acc, a) => acc + a.cents, 0);
      const payment = await tx.payment.create({
        data: {
          studentId: student.id,
          siteId,
          receiptNumber: nextReceipt(st.site),
          amount: money(total),
          method,
          operationNumber:
            method === 'CASH' ? null : `DEMO-${methodIdx.toString().padStart(6, '0')}`,
          paidAt: paidAtFor(paidOn),
          registeredById: adminId,
        },
        select: { id: true },
      });
      for (const a of allocations) {
        await tx.paymentAllocation.create({
          data: { paymentId: payment.id, chargeId: a.chargeId, amount: money(a.cents) },
        });
      }
    };

    const enrollmentFee = await createCharge({
      concept: 'ENROLLMENT_FEE',
      periodStart: startDate,
      periodEnd: null,
      description: 'Matrícula',
      amountCents: ENROLLMENT_FEE_CENTS,
      discountCents: 0,
      dueDate: startDate,
      paidCents: ENROLLMENT_FEE_CENTS,
    });

    let lastDue = startDate;
    for (let k = 0; k < cycles; k++) {
      const periodStart = addMonthsClamped(startDate, k);
      const periodEnd = addDays(addMonthsClamped(startDate, k + 1), -1);
      const dueDate = periodStart;
      const isCurrent = k === cycles - 1;
      const paidCents =
        !isCurrent || st.scenario === 'paid'
          ? netMonthly
          : st.scenario === 'partial'
            ? PARTIAL_PAYMENT_CENTS
            : 0;
      const charge = await createCharge({
        concept: 'MONTHLY_FEE',
        periodStart,
        periodEnd,
        description: `Mensualidad ${periodStart} al ${periodEnd}`,
        amountCents: MONTHLY_FEE_CENTS,
        discountCents: st.discountCents,
        dueDate,
        paidCents,
      });
      if (k === 0 && paidCents === netMonthly) {
        // One receipt covering enrollment fee + first month (two allocations).
        await pay(startDate, [
          { chargeId: enrollmentFee.id, cents: ENROLLMENT_FEE_CENTS },
          { chargeId: charge.id, cents: netMonthly },
        ]);
      } else {
        if (k === 0)
          await pay(startDate, [{ chargeId: enrollmentFee.id, cents: ENROLLMENT_FEE_CENTS }]);
        if (paidCents > 0)
          await pay(addDays(periodStart, 1), [{ chargeId: charge.id, cents: paidCents }]);
      }
      lastDue = dueDate;
    }
    const owesSince = st.scenario === 'overdue' || st.scenario === 'partial' ? lastDue : null;

    // --- Attendances: last 3 weeks of scheduled sessions (some absences / late arrivals) ---
    let n = 0;
    for (let offset = -ATTENDANCE_WINDOW_DAYS; offset < 0; offset++) {
      const sessionDate = addDays(today, offset);
      if (sessionDate < startDate) continue;
      const weekday = WEEKDAYS[day(sessionDate).getUTCDay()];
      const schedule = weekday ? group.schedules.get(weekday) : undefined;
      if (!schedule) continue;
      n++;
      if (n % 6 === 0) continue; // absent: no row (ABSENT rows are created by the attendance closing job, B8)
      const late = n % 7 === 3;
      await tx.attendance.create({
        data: {
          studentId: student.id,
          siteId,
          groupId: group.id,
          groupScheduleId: schedule.id,
          sessionDate: day(sessionDate),
          checkedInAt: limaInstant(sessionDate, schedule.start, late ? 20 : -5),
          status: late ? 'LATE' : 'PRESENT',
          method: 'QR',
          recordedById: adminId,
          hadOverdueDebt: owesSince !== null && sessionDate > owesSince,
        },
      });
    }
  }
  return receiptCounters;
}
