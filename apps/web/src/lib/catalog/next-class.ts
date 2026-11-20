import {
  addDaysIso,
  type GroupScheduleDto,
  limaClock,
  type StudentScheduleItemDto,
  weekdayOf,
} from '@alq/shared';

/**
 * F16 · next class of a student from the weekly schedule (portal home, record and QR): the
 * group and its coach next to "when". Only ACTIVE enrollments already started, skipping the
 * days of a leave. Class cancellations are not known here: it is the planned schedule.
 * Pure: unit-tested.
 */
export interface NextClass {
  date: string;
  slot: GroupScheduleDto;
  group: StudentScheduleItemDto['group'];
  /** Today and already started (it has not ended yet). */
  now: boolean;
}

/** Two weeks are enough: every group meets at least once a week. */
const HORIZON_DAYS = 14;

const minutesOf = (time: string) => {
  const [h, m] = time.split(':');
  return Number(h) * 60 + Number(m);
};

function onLeave(item: StudentScheduleItemDto, date: string): boolean {
  return item.leave !== null && item.leave.startDate <= date && date <= item.leave.endDate;
}

export function nextClass(
  items: readonly StudentScheduleItemDto[],
  at: Date = new Date(),
): NextClass | null {
  const clock = limaClock(at);
  for (let offset = 0; offset < HORIZON_DAYS; offset += 1) {
    const date = addDaysIso(clock.date, offset);
    const weekday = weekdayOf(date);
    let best: NextClass | null = null;
    for (const item of items) {
      if (item.status !== 'ACTIVE' || item.startDate > date || onLeave(item, date)) continue;
      for (const slot of item.schedules) {
        if (slot.weekday !== weekday) continue;
        if (offset === 0 && minutesOf(slot.endTime) <= clock.minutes) continue;
        if (best && best.slot.startTime <= slot.startTime) continue;
        best = {
          date,
          slot,
          group: item.group,
          now: offset === 0 && minutesOf(slot.startTime) <= clock.minutes,
        };
      }
    }
    if (best) return best;
  }
  return null;
}

const WEEKDAY_NAMES: Record<string, string> = {
  MONDAY: 'lunes',
  TUESDAY: 'martes',
  WEDNESDAY: 'miércoles',
  THURSDAY: 'jueves',
  FRIDAY: 'viernes',
  SATURDAY: 'sábado',
  SUNDAY: 'domingo',
};

/** "Ahora", "Hoy", "Mañana" or "El jueves 20/11". */
export function nextClassWhen(next: NextClass, at: Date = new Date()): string {
  const today = limaClock(at).date;
  if (next.now) return 'Ahora';
  if (next.date === today) return 'Hoy';
  if (next.date === addDaysIso(today, 1)) return 'Mañana';
  const [, month, day] = next.date.split('-');
  return `El ${WEEKDAY_NAMES[next.slot.weekday] ?? ''} ${day}/${month}`;
}
