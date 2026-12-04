// B34 · Showcase dataset for demos (`pnpm demo:reset`), written ON TOP of the base demo seed
// (seedDemo: LIM-01, LIM-02 and the demo accounts). Never used by the normal seed, the tests'
// fixtures or production. Runs inside the caller's transaction.
import { addDays, day, WEEKDAYS } from '../dates.js';
import type { Tx } from '../types.js';
import { writeShowcaseCatalog } from './catalog.js';
import { buildShowcasePlan } from './plan.js';
import { createRng, seedFromDate } from './random.js';
import { renumberReceipts } from './receipts.js';
import { type StudentContext, writeShowcaseStudent } from './students.js';

export { buildShowcasePlan } from './plan.js';

export interface ShowcaseSummary {
  students: number;
  withdrawn: number;
  guardians: number;
}

const CANCELLED_GROUP = 'Sub-11';
const LEAVE_GROUP = 'Sub-9';

/** Most recent class of the group between 5 and 12 days ago (the rain-cancelled one). */
function cancellationDate(today: string, weekdays: Set<string>): string | null {
  for (let offset = -5; offset >= -12; offset--) {
    const date = addDays(today, offset);
    const weekday = WEEKDAYS[day(date).getUTCDay()];
    if (weekday && weekdays.has(weekday)) return date;
  }
  return null;
}

export async function seedShowcase(
  tx: Tx,
  passwordHash: string,
  today: string,
  now: Date,
): Promise<ShowcaseSummary> {
  const plan = buildShowcasePlan(today);
  const rng = createRng(seedFromDate(`${today}/writer`));
  const catalog = await writeShowcaseCatalog(tx, plan, passwordHash, today, now);

  const rainGroup = catalog.groups.get(CANCELLED_GROUP);
  const rainSite = rainGroup ? catalog.sites.get(rainGroup.siteCode) : undefined;
  const rainDate = rainGroup ? cancellationDate(today, new Set(rainGroup.schedules.keys())) : null;
  const ctx: StudentContext = {
    today,
    now,
    cancelled: new Map(rainDate ? [[CANCELLED_GROUP, new Set([rainDate])]] : []),
    leaves: new Map(),
    receipts: { next: 0 },
  };
  const onLeave = plan.students.find(
    (s) =>
      s.group === LEAVE_GROUP &&
      s.endDate === null &&
      s.payer !== 'debtor' &&
      s.startDate <= addDays(today, -30),
  );
  if (onLeave) {
    ctx.leaves.set(onLeave.index, {
      start: addDays(today, -5),
      end: addDays(today, 10),
      reason: 'Lesión de tobillo, reposo médico (demo)',
    });
  }

  const written = new Map<number, { enrollmentId: string; studentId: string }>();
  for (const st of plan.students) {
    written.set(st.index, await writeShowcaseStudent(tx, rng, catalog, st, ctx));
  }

  if (rainGroup && rainSite && rainDate) {
    const weekday = WEEKDAYS[day(rainDate).getUTCDay()];
    const cancellation = await tx.classCancellation.create({
      data: {
        siteId: rainSite.id,
        groupId: rainGroup.id,
        groupScheduleId: weekday ? (rainGroup.schedules.get(weekday)?.id ?? null) : null,
        sessionDate: day(rainDate),
        reason: 'Lluvia intensa: cancha cerrada (demo)',
        createdById: rainSite.adminId,
      },
      select: { id: true },
    });
    const enrolled = plan.students.filter(
      (s) =>
        s.group === CANCELLED_GROUP &&
        s.startDate <= rainDate &&
        (s.endDate === null || s.endDate >= rainDate),
    );
    await tx.makeupCredit.createMany({
      data: enrolled.flatMap((s) => {
        const ids = written.get(s.index);
        return ids
          ? [
              {
                studentId: ids.studentId,
                siteId: rainSite.id,
                cancellationId: cancellation.id,
                expiresOn: day(addDays(rainDate, 30)),
              },
            ]
          : [];
      }),
    });
  }

  for (const [index, leave] of ctx.leaves) {
    const ids = written.get(index);
    const st = plan.students.find((s) => s.index === index);
    const site = st ? catalog.sites.get(st.site) : undefined;
    if (!ids || !site) continue;
    await tx.enrollmentLeave.create({
      data: {
        enrollmentId: ids.enrollmentId,
        studentId: ids.studentId,
        siteId: site.id,
        startDate: day(leave.start),
        endDate: day(leave.end),
        reason: leave.reason,
        createdById: site.adminId,
      },
    });
  }

  await renumberReceipts(tx);
  return {
    students: plan.students.length,
    withdrawn: plan.students.filter((s) => s.endDate !== null).length,
    guardians: plan.guardians.length,
  };
}
