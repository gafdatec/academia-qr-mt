import { describe, expect, it } from 'vitest';
import {
  findOverlaps,
  GroupCreateSchema,
  GroupScheduleCreateSchema,
  GroupScheduleUpdateSchema,
  GroupUpdateSchema,
  minutesOfDay,
  slotsOverlap,
} from './groups.js';

const slot = (weekday: 'MONDAY' | 'TUESDAY', startTime: string, endTime: string) => ({
  weekday,
  startTime,
  endTime,
});

describe('group schedules', () => {
  it('parses HH:MM and minutes of day', () => {
    expect(minutesOfDay('16:30')).toBe(990);
    const ok = GroupScheduleCreateSchema.safeParse(slot('MONDAY', '16:00', '17:30'));
    expect(ok.success).toBe(true);
    for (const t of ['24:00', '7:00', '16:60', '16:00:00', 'x']) {
      expect(GroupScheduleCreateSchema.safeParse(slot('MONDAY', t, '23:00')).success, t).toBe(
        false,
      );
    }
  });

  it('needs 15..360 minutes, end after start', () => {
    expect(GroupScheduleCreateSchema.safeParse(slot('MONDAY', '16:00', '16:10')).success).toBe(
      false,
    );
    expect(GroupScheduleCreateSchema.safeParse(slot('MONDAY', '16:00', '15:00')).success).toBe(
      false,
    );
    expect(GroupScheduleCreateSchema.safeParse(slot('MONDAY', '06:00', '12:01')).success).toBe(
      false,
    );
    expect(GroupScheduleUpdateSchema.safeParse({}).success).toBe(false);
    expect(GroupScheduleUpdateSchema.safeParse({ location: null }).success).toBe(true);
  });

  it('detects overlaps on the same weekday only; touching ends are fine', () => {
    expect(slotsOverlap(slot('MONDAY', '16:00', '17:00'), slot('MONDAY', '17:00', '18:00'))).toBe(
      false,
    );
    expect(slotsOverlap(slot('MONDAY', '16:00', '17:30'), slot('MONDAY', '17:00', '18:00'))).toBe(
      true,
    );
    expect(slotsOverlap(slot('MONDAY', '16:00', '17:30'), slot('TUESDAY', '16:00', '17:30'))).toBe(
      false,
    );
    expect(
      findOverlaps([
        slot('MONDAY', '16:00', '17:00'),
        slot('TUESDAY', '16:00', '17:00'),
        slot('MONDAY', '16:30', '18:00'),
      ]),
    ).toEqual([[0, 2]]);
  });
});

describe('GroupCreateSchema / GroupUpdateSchema', () => {
  it('accepts a group with schedules and defaults schedules to []', () => {
    const g = GroupCreateSchema.parse({
      name: '  Sub   10 ',
      minBirthYear: 2016,
      maxBirthYear: 2017,
    });
    expect(g.name).toBe('Sub 10');
    expect(g.schedules).toEqual([]);
  });

  it('rejects overlapping schedules, inverted birth years, bad capacity and unknown keys', () => {
    const overlap = GroupCreateSchema.safeParse({
      name: 'Sub-8',
      schedules: [slot('MONDAY', '16:00', '17:30'), slot('MONDAY', '17:00', '18:00')],
    });
    expect(overlap.success).toBe(false);
    expect(
      GroupCreateSchema.safeParse({ name: 'X1', minBirthYear: 2018, maxBirthYear: 2016 }).success,
    ).toBe(false);
    expect(GroupCreateSchema.safeParse({ name: 'X1', capacity: 0 }).success).toBe(false);
    expect(GroupCreateSchema.safeParse({ name: 'X1', capacity: 1.5 }).success).toBe(false);
    expect(GroupCreateSchema.safeParse({ name: 'X1', status: 'ACTIVE' }).success).toBe(false);
  });

  it('update is partial, non-empty, and never moves the group to another site', () => {
    expect(GroupUpdateSchema.safeParse({}).success).toBe(false);
    expect(GroupUpdateSchema.safeParse({ capacity: null }).success).toBe(true);
    expect(
      GroupUpdateSchema.safeParse({ siteId: '0198a0a0-0000-7000-8000-000000000000' }).success,
    ).toBe(false);
    expect(GroupUpdateSchema.safeParse({ status: 'INACTIVE' }).success).toBe(true);
  });
});
