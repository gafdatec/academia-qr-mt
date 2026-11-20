import {
  type GroupScheduleCreateInput,
  type GroupScheduleDto,
  MAX_SESSION_MINUTES,
  MIN_SESSION_MINUTES,
  minutesOfDay,
  slotsOverlap,
  WEEKDAYS,
} from '@alq/shared';
import { z } from 'zod';
import { optionalTextField } from '@/lib/validation/fields';
import { WEEKDAY_LABELS } from './labels';

/** `<input type="time">` gives "HH:MM" (24 h); same pattern as the API `TimeOfDaySchema`. */
const timeField = (label: string) =>
  z
    .string()
    .trim()
    .min(1, { message: `Ingresa la hora de ${label}.` })
    .regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, { message: 'Usa una hora como 16:30.' });

export const slotFields = {
  weekday: z.enum(WEEKDAYS, { message: 'Elige el día.' }),
  startTime: timeField('inicio'),
  endTime: timeField('fin'),
  location: optionalTextField(1, 80),
};

export const slotSchema = z.object(slotFields);
export type SlotFormInput = z.input<typeof slotSchema>;
export type SlotFormData = z.output<typeof slotSchema>;

export const DURATION_MESSAGE = `La clase debe durar entre ${MIN_SESSION_MINUTES} minutos y ${MAX_SESSION_MINUTES / 60} horas (y terminar después de empezar).`;

export function durationOk(slot: { startTime: string; endTime: string }): boolean {
  const minutes = minutesOfDay(slot.endTime) - minutesOfDay(slot.startTime);
  return minutes >= MIN_SESSION_MINUTES && minutes <= MAX_SESSION_MINUTES;
}

type Slot = Pick<GroupScheduleDto, 'weekday' | 'startTime' | 'endTime'>;

export function overlapMessage(other: Slot): string {
  return `Se cruza con el ${WEEKDAY_LABELS[other.weekday].toLowerCase()} ${other.startTime}–${other.endTime}.`;
}

/**
 * One slot of an existing group (add or edit). `others` are the group's other slots: the API
 * answers SCHEDULE_OVERLAP too, but the form says it first and names the clashing slot.
 */
export function slotFormSchema(others: readonly Slot[]) {
  return slotSchema.superRefine((slot, ctx) => {
    if (!durationOk(slot)) {
      ctx.addIssue({ code: 'custom', path: ['endTime'], message: DURATION_MESSAGE });
      return;
    }
    const clash = others.find((o) => slotsOverlap(o, slot));
    if (clash)
      ctx.addIssue({ code: 'custom', path: ['startTime'], message: overlapMessage(clash) });
  });
}

export function emptySlot(weekday: SlotFormInput['weekday'] = 'MONDAY'): SlotFormInput {
  return { weekday, startTime: '16:00', endTime: '17:30', location: '' };
}

export function slotValues(slot: GroupScheduleDto): SlotFormInput {
  return {
    weekday: slot.weekday,
    startTime: slot.startTime,
    endTime: slot.endTime,
    location: slot.location ?? '',
  };
}

export function toSlotPayload(data: SlotFormData): GroupScheduleCreateInput {
  return { ...data };
}

/** PATCH body with the changed fields only (empty = no request). Times travel together. */
export function toSlotUpdatePayload(
  slot: GroupScheduleDto,
  data: SlotFormData,
): Partial<GroupScheduleCreateInput> {
  const patch: Partial<GroupScheduleCreateInput> = {};
  if (data.weekday !== slot.weekday) patch.weekday = data.weekday;
  if (data.startTime !== slot.startTime || data.endTime !== slot.endTime) {
    patch.startTime = data.startTime;
    patch.endTime = data.endTime;
  }
  if (data.location !== slot.location) patch.location = data.location;
  return patch;
}
