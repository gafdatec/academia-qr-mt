import {
  FeePlanCreateSchema,
  FeePlanUpdateSchema,
  GroupCreateSchema,
  GroupScheduleCreateSchema,
  GroupUpdateSchema,
} from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { feePlan, group, slot } from '@/test/catalog-fixtures';
import { SITE_A_ID } from '@/test/fixtures';
import {
  feePlanFormSchema,
  feePlanFormValues,
  newFeePlanFormValues,
  toFeePlanCreatePayload,
  toFeePlanUpdatePayload,
} from './fee-plan-form';
import {
  groupCreateFormSchema,
  groupEditFormSchema,
  groupEditValues,
  newGroupFormValues,
  toGroupCreatePayload,
  toGroupUpdatePayload,
} from './group-form';
import { slotFormSchema, toSlotPayload, toSlotUpdatePayload } from './schedule-form';

const _TODAY = '2026-11-09';
const _price = (id: string) => (id === feePlan().id ? '120.00' : null);
const errorPaths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  (result.error?.issues ?? []).map((i) => i.path.join('.'));

describe('group form', () => {
  const valid = {
    ...newGroupFormValues(SITE_A_ID),
    name: '  Sub-10   tarde ',
    minBirthYear: '2016',
    maxBirthYear: '2017',
    capacity: '20',
    schedules: [
      { weekday: 'MONDAY', startTime: '16:00', endTime: '17:30', location: '' },
      { weekday: 'MONDAY', startTime: '17:30', endTime: '19:00', location: 'Cancha 2' },
    ],
  } as const;

  it('builds a payload the API accepts (touching slots are allowed)', () => {
    const data = groupCreateFormSchema.parse(valid);
    const payload = toGroupCreatePayload(data);
    expect(GroupCreateSchema.safeParse(payload).success).toBe(true);
    expect(payload).toMatchObject({ name: 'Sub-10 tarde', minBirthYear: 2016, capacity: 20 });
    expect(payload).not.toHaveProperty('category');
  });

  it('flags overlapping and too short slots, and reversed birth years', () => {
    const result = groupCreateFormSchema.safeParse({
      ...valid,
      minBirthYear: '2018',
      schedules: [
        valid.schedules[0],
        { weekday: 'MONDAY', startTime: '17:00', endTime: '18:00', location: '' },
        { weekday: 'FRIDAY', startTime: '10:00', endTime: '10:10', location: '' },
      ],
    });
    expect(errorPaths(result)).toEqual(
      expect.arrayContaining(['minBirthYear', 'schedules.1.startTime', 'schedules.2.endTime']),
    );
  });

  it('edits send only the changed fields (birth years together)', () => {
    const g = group();
    const same = groupEditFormSchema.parse(groupEditValues(g));
    expect(toGroupUpdatePayload(g, same)).toEqual({});
    const data = groupEditFormSchema.parse({
      ...groupEditValues(g),
      maxBirthYear: '2016',
      capacity: '',
    });
    const patch = toGroupUpdatePayload(g, data);
    expect(patch).toEqual({ minBirthYear: 2014, maxBirthYear: 2016, capacity: null });
    expect(GroupUpdateSchema.safeParse(patch).success).toBe(true);
  });
});

describe('schedule slot form', () => {
  it('checks the other slots of the group and builds API payloads', () => {
    const schema = slotFormSchema([slot()]);
    expect(
      errorPaths(
        schema.safeParse({ weekday: 'MONDAY', startTime: '17:00', endTime: '18:00', location: '' }),
      ),
    ).toEqual(['startTime']);
    expect(
      errorPaths(
        schema.safeParse({ weekday: 'TUESDAY', startTime: '7:00', endTime: '08:00', location: '' }),
      ),
    ).toContain('startTime');
    const data = schema.parse({
      weekday: 'TUESDAY',
      startTime: '07:00',
      endTime: '08:00',
      location: ' ',
    });
    expect(GroupScheduleCreateSchema.safeParse(toSlotPayload(data)).success).toBe(true);
    expect(toSlotUpdatePayload(slot(), data)).toEqual({
      weekday: 'TUESDAY',
      startTime: '07:00',
      endTime: '08:00',
    });
    // Editing a slot excludes itself from the overlap check.
    expect(slotFormSchema([]).safeParse({ ...slot(), location: '' }).success).toBe(true);
  });
});

describe('fee plan form', () => {
  it('sends the amount as a string and only the field of the mode', () => {
    const data = feePlanFormSchema.parse({
      ...newFeePlanFormValues(SITE_A_ID),
      name: 'Mensualidad',
      amount: '120,5',
      dueDay: '5',
    });
    const payload = toFeePlanCreatePayload(data);
    expect(payload).toMatchObject({
      amount: '120.5',
      billingMode: 'ENROLLMENT_CYCLE',
      dueDay: null,
    });
    expect(FeePlanCreateSchema.safeParse(payload).success).toBe(true);
  });

  it('rejects amounts the API refuses or that make no sense', () => {
    for (const amount of ['', '0', '12.345', '-5', '120 soles', '100000']) {
      const result = feePlanFormSchema.safeParse({
        ...newFeePlanFormValues(SITE_A_ID),
        name: 'Plan',
        amount,
      });
      expect(errorPaths(result), amount).toContain('amount');
    }
  });

  it('needs the due day for calendar months (1–28)', () => {
    const base = {
      ...newFeePlanFormValues(SITE_A_ID),
      name: 'Plan',
      amount: '100',
      billingMode: 'CALENDAR_MONTH',
    } as const;
    expect(errorPaths(feePlanFormSchema.safeParse(base))).toEqual(['dueDay']);
    expect(errorPaths(feePlanFormSchema.safeParse({ ...base, dueDay: '31' }))).toEqual(['dueDay']);
    const payload = toFeePlanCreatePayload(feePlanFormSchema.parse({ ...base, dueDay: '5' }));
    expect(FeePlanCreateSchema.safeParse(payload).success).toBe(true);
  });

  it('edits send changed fields; a mode change sends the whole rule', () => {
    const plan = feePlan();
    expect(toFeePlanUpdatePayload(plan, feePlanFormSchema.parse(feePlanFormValues(plan)))).toEqual(
      {},
    );
    const amount = toFeePlanUpdatePayload(
      plan,
      feePlanFormSchema.parse({ ...feePlanFormValues(plan), amount: '120' }),
    );
    expect(amount).toEqual({});
    const mode = toFeePlanUpdatePayload(
      plan,
      feePlanFormSchema.parse({
        ...feePlanFormValues(plan),
        billingMode: 'CALENDAR_MONTH',
        dueDay: '10',
      }),
    );
    expect(mode).toEqual({
      billingMode: 'CALENDAR_MONTH',
      dueDay: 10,
      sessionsPerCycle: null,
      cycleDays: null,
    });
    expect(FeePlanUpdateSchema.safeParse(mode).success).toBe(true);
  });
});
