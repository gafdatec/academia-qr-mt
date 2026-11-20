import {
  GROUP_STATUSES,
  type GroupCreateInput,
  type GroupDto,
  type GroupUpdateInput,
  MAX_BIRTH_YEAR,
  MAX_GROUP_CAPACITY,
  MAX_SCHEDULES_PER_GROUP,
  MIN_BIRTH_YEAR,
  slotsOverlap,
} from '@alq/shared';
import { z } from 'zod';
import { optionalIntField, optionalTextField, textField } from '@/lib/validation/fields';
import {
  DURATION_MESSAGE,
  durationOk,
  emptySlot,
  overlapMessage,
  type SlotFormInput,
  slotSchema,
  toSlotPayload,
} from './schedule-form';

const groupFields = {
  name: textField('el nombre', 2, 80),
  category: optionalTextField(1, 40),
  minBirthYear: optionalIntField(MIN_BIRTH_YEAR, MAX_BIRTH_YEAR),
  maxBirthYear: optionalIntField(MIN_BIRTH_YEAR, MAX_BIRTH_YEAR),
  coachName: optionalTextField(2, 120),
  capacity: optionalIntField(1, MAX_GROUP_CAPACITY),
};

function checkBirthYears(
  v: { minBirthYear: number | null; maxBirthYear: number | null },
  ctx: z.RefinementCtx,
): void {
  if (v.minBirthYear !== null && v.maxBirthYear !== null && v.minBirthYear > v.maxBirthYear) {
    ctx.addIssue({
      code: 'custom',
      path: ['minBirthYear'],
      message: 'El año "desde" no puede ser mayor que el año "hasta".',
    });
  }
}

/** New group with its weekly schedule (overlaps and durations are checked slot by slot). */
export const groupCreateFormSchema = z
  .object({
    siteId: z.string().min(1, { message: 'Elige el local.' }).pipe(z.uuid()),
    ...groupFields,
    schedules: z
      .array(slotSchema)
      .max(MAX_SCHEDULES_PER_GROUP, { message: `Máximo ${MAX_SCHEDULES_PER_GROUP} horarios.` }),
  })
  .superRefine((value, ctx) => {
    checkBirthYears(value, ctx);
    value.schedules.forEach((slot, i) => {
      if (!durationOk(slot)) {
        ctx.addIssue({
          code: 'custom',
          path: ['schedules', i, 'endTime'],
          message: DURATION_MESSAGE,
        });
        return;
      }
      const clash = value.schedules.slice(0, i).find((o) => durationOk(o) && slotsOverlap(o, slot));
      if (clash) {
        ctx.addIssue({
          code: 'custom',
          path: ['schedules', i, 'startTime'],
          message: overlapMessage(clash),
        });
      }
    });
  });
export type GroupCreateFormInput = z.input<typeof groupCreateFormSchema>;
export type GroupCreateFormData = z.output<typeof groupCreateFormSchema>;

export function newGroupFormValues(siteId: string | null): GroupCreateFormInput {
  return {
    siteId: siteId ?? '',
    name: '',
    category: '',
    minBirthYear: '',
    maxBirthYear: '',
    coachName: '',
    capacity: '',
    schedules: [emptySlot()],
  };
}

/** Optional fields are left out when empty (the API stores null by default). */
export function toGroupCreatePayload(data: GroupCreateFormData): GroupCreateInput {
  const { schedules, ...group } = data;
  const payload: GroupCreateInput = {
    siteId: group.siteId,
    name: group.name,
    schedules: schedules.map(toSlotPayload),
  };
  for (const key of [
    'category',
    'minBirthYear',
    'maxBirthYear',
    'coachName',
    'capacity',
  ] as const) {
    if (group[key] !== null) Object.assign(payload, { [key]: group[key] });
  }
  return payload;
}

/** Edit: the same fields plus status (the site of a group never changes). Slots: on the record. */
export const groupEditFormSchema = z
  .object({ ...groupFields, status: z.enum(GROUP_STATUSES) })
  .superRefine(checkBirthYears);
export type GroupEditFormInput = z.input<typeof groupEditFormSchema>;
export type GroupEditFormData = z.output<typeof groupEditFormSchema>;

const str = (value: string | number | null) => (value === null ? '' : String(value));

export function groupEditValues(group: GroupDto): GroupEditFormInput {
  return {
    name: group.name,
    category: str(group.category),
    minBirthYear: str(group.minBirthYear),
    maxBirthYear: str(group.maxBirthYear),
    coachName: str(group.coachName),
    capacity: str(group.capacity),
    status: group.status,
  };
}

/** PATCH body with the changed fields only (empty = no request). Birth years travel together. */
export function toGroupUpdatePayload(group: GroupDto, data: GroupEditFormData): GroupUpdateInput {
  const patch: GroupUpdateInput = {};
  if (data.name !== group.name) patch.name = data.name;
  if (data.category !== group.category) patch.category = data.category;
  if (data.minBirthYear !== group.minBirthYear || data.maxBirthYear !== group.maxBirthYear) {
    patch.minBirthYear = data.minBirthYear;
    patch.maxBirthYear = data.maxBirthYear;
  }
  if (data.coachName !== group.coachName) patch.coachName = data.coachName;
  if (data.capacity !== group.capacity) patch.capacity = data.capacity;
  if (data.status !== group.status) patch.status = data.status;
  return patch;
}

export type { SlotFormInput };
