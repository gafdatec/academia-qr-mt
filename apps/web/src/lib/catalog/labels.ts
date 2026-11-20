import {
  type BillingModeName,
  discountCents,
  type EnrollmentStatusName,
  type GroupDto,
  type GroupScheduleDto,
  type GroupStatusName,
  moneyToCents,
  WEEKDAYS,
  type WeekdayName,
} from '@alq/shared';

/** Spanish (Peru) labels and small pure helpers for groups, fee plans and enrollments. */
export const WEEKDAY_LABELS: Record<WeekdayName, string> = {
  MONDAY: 'Lunes',
  TUESDAY: 'Martes',
  WEDNESDAY: 'Miércoles',
  THURSDAY: 'Jueves',
  FRIDAY: 'Viernes',
  SATURDAY: 'Sábado',
  SUNDAY: 'Domingo',
};

export const WEEKDAY_SHORT: Record<WeekdayName, string> = {
  MONDAY: 'Lun',
  TUESDAY: 'Mar',
  WEDNESDAY: 'Mié',
  THURSDAY: 'Jue',
  FRIDAY: 'Vie',
  SATURDAY: 'Sáb',
  SUNDAY: 'Dom',
};

export const GROUP_STATUS_LABELS: Record<GroupStatusName, string> = {
  ACTIVE: 'Activo',
  INACTIVE: 'Inactivo',
};

export const ENROLLMENT_STATUS_LABELS: Record<EnrollmentStatusName, string> = {
  ACTIVE: 'Activa',
  PAUSED: 'Pausada',
  ENDED: 'Finalizada',
};

export const ENROLLMENT_STATUS_TONES = {
  ACTIVE: 'success',
  PAUSED: 'warning',
  ENDED: 'muted',
} as const satisfies Record<EnrollmentStatusName, string>;

export const BILLING_MODE_LABELS: Record<BillingModeName, string> = {
  ENROLLMENT_CYCLE: 'Mensual desde el día de matrícula',
  CALENDAR_MONTH: 'Mensual por mes calendario',
  SESSION_PACKAGE: 'Paquete de clases (sin cobro automático)',
};

/** Modes offered for new plans: the academy bills monthly (B10); packages have no billing yet. */
export const NEW_PLAN_MODES: readonly BillingModeName[] = ['ENROLLMENT_CYCLE', 'CALENDAR_MONTH'];

const weekdayIndex = (day: WeekdayName) => WEEKDAYS.indexOf(day);

/** Monday first, then by start time (the API already returns them in this order). */
export function sortSlots<T extends Pick<GroupScheduleDto, 'weekday' | 'startTime'>>(
  slots: readonly T[],
): T[] {
  return [...slots].sort(
    (a, b) =>
      weekdayIndex(a.weekday) - weekdayIndex(b.weekday) || a.startTime.localeCompare(b.startTime),
  );
}

/** "Lun 16:00–17:30". */
export function formatSlot(slot: Pick<GroupScheduleDto, 'weekday' | 'startTime' | 'endTime'>) {
  return `${WEEKDAY_SHORT[slot.weekday]} ${slot.startTime}–${slot.endTime}`;
}

/** "Lun y Mié 16:00–17:30 · Sáb 09:00–10:30" (days with the same hours are grouped). */
export function scheduleSummary(slots: readonly GroupScheduleDto[]): string {
  if (slots.length === 0) return 'Sin horario';
  const byHours = new Map<string, WeekdayName[]>();
  for (const slot of sortSlots(slots)) {
    const key = `${slot.startTime}–${slot.endTime}`;
    const days = byHours.get(key) ?? [];
    if (!days.includes(slot.weekday)) days.push(slot.weekday);
    byHours.set(key, days);
  }
  return [...byHours.entries()]
    .map(([hours, days]) => {
      const names = days.map((d) => WEEKDAY_SHORT[d]);
      const list =
        names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names.at(-1)}` : names[0];
      return `${list} ${hours}`;
    })
    .join(' · ');
}

/** "2016–2017", "Desde 2016", "Hasta 2017" or null when the group has no age range. */
export function birthYearsLabel(group: Pick<GroupDto, 'minBirthYear' | 'maxBirthYear'>) {
  const { minBirthYear: min, maxBirthYear: max } = group;
  if (min !== null && max !== null) return min === max ? `${min}` : `${min}–${max}`;
  if (min !== null) return `Desde ${min}`;
  if (max !== null) return `Hasta ${max}`;
  return null;
}

/** Same rule as the API (STUDENT_OUT_OF_CATEGORY): birth year inside the group's range. */
export function isInCategory(
  birthDate: string,
  group: Pick<GroupDto, 'minBirthYear' | 'maxBirthYear'>,
): boolean {
  const year = Number(birthDate.slice(0, 4));
  if (group.minBirthYear !== null && year < group.minBirthYear) return false;
  if (group.maxBirthYear !== null && year > group.maxBirthYear) return false;
  return true;
}

/** "12 / 20 alumnos" or "12 alumnos" without capacity. */
export function occupancyLabel(group: Pick<GroupDto, 'openEnrollments' | 'capacity'>) {
  const n = group.openEnrollments;
  if (group.capacity === null) return n === 1 ? '1 alumno' : `${n} alumnos`;
  return `${n} / ${group.capacity} alumnos`;
}

export function isGroupFull(group: Pick<GroupDto, 'openEnrollments' | 'capacity'>): boolean {
  return group.capacity !== null && group.openEnrollments >= group.capacity;
}

export interface DiscountValues {
  discountAmount: string;
  discountPercent: number;
}

/** "20 %", "S/ 30.00" or null without discount. */
export function discountLabel(d: DiscountValues, formatMoney: (v: string) => string) {
  if (d.discountPercent > 0) return `${d.discountPercent} %`;
  if (moneyToCents(d.discountAmount) > 0) return formatMoney(d.discountAmount);
  return null;
}

/** Monthly amount after the discount (same rounding as B10 `discountCents`), in cents. */
export function netCents(planAmount: string, d: DiscountValues): number {
  const base = moneyToCents(planAmount);
  return (
    base -
    discountCents(base, { amountCents: moneyToCents(d.discountAmount), percent: d.discountPercent })
  );
}

/** Day of the month the fee is due (B10: the anchor's day, clamped at month end). */
export function paymentDayLabel(anchorDate: string): string {
  const day = Number(anchorDate.slice(8, 10));
  return day >= 29 ? `${day} de cada mes (o el último día del mes)` : `${day} de cada mes`;
}

/** F16 · "Prof. Juan Pérez" (kept as typed when the name already starts with "Prof"). */
export function coachLabel(name: string): string {
  const clean = name.trim();
  return /^prof/i.test(clean) ? clean : `Prof. ${clean}`;
}
