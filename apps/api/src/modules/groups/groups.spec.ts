import { describe, expect, it } from 'vitest';
import { fromDbTime, toDbTime } from './catalog.db.js';
import { type GroupRow, groupSnapshot, toGroupDto } from './groups.mapper.js';

describe('catalog time helpers', () => {
  it('stores wall-clock HH:MM as a UTC time(0) and reads it back unchanged', () => {
    expect(toDbTime('16:30').toISOString()).toBe('1970-01-01T16:30:00.000Z');
    for (const t of ['00:00', '07:05', '23:59']) expect(fromDbTime(toDbTime(t))).toBe(t);
  });
});

describe('groups mapper', () => {
  const row = {
    id: 'g1',
    site: { id: 's1', code: 'LIM-01', name: 'Sede' },
    name: 'Sub-10',
    category: 'Sub-10',
    minBirthYear: 2016,
    maxBirthYear: 2017,
    coachName: 'Prof. X',
    capacity: 20,
    status: 'ACTIVE',
    createdAt: new Date('2026-11-07T15:00:00Z'),
    updatedAt: new Date('2026-11-07T15:00:00Z'),
    deletedAt: null,
    schedules: [
      {
        id: 'sc1',
        weekday: 'MONDAY',
        startTime: toDbTime('16:00'),
        endTime: toDbTime('17:30'),
        location: null,
      },
    ],
    _count: { enrollments: 3 },
  } as unknown as GroupRow;

  it('maps open enrollments and schedule times', () => {
    const dto = toGroupDto(row);
    expect(dto.openEnrollments).toBe(3);
    expect(dto.schedules[0]).toEqual({
      id: 'sc1',
      weekday: 'MONDAY',
      startTime: '16:00',
      endTime: '17:30',
      location: null,
    });
    expect(dto.deletedAt).toBeNull();
  });

  it('audit snapshot carries no ids or timestamps', () => {
    expect(Object.keys(groupSnapshot(row)).sort()).toEqual([
      'capacity',
      'category',
      'coachName',
      'maxBirthYear',
      'minBirthYear',
      'name',
      'status',
    ]);
  });
});
