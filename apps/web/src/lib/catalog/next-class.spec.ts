import type { StudentScheduleItemDto } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import { coachLabel } from './labels';
import { nextClass, nextClassWhen } from './next-class';

// 2026-11-17 is a Tuesday. Lima = UTC−5.
const at = (date: string, time: string) => new Date(`${date}T${time}:00-05:00`);

function item(over: Partial<StudentScheduleItemDto> = {}): StudentScheduleItemDto {
  return {
    enrollmentId: 'e1',
    status: 'ACTIVE',
    startDate: '2026-01-05',
    group: { id: 'g1', name: 'Sub-12 tarde', category: 'Sub-12', coachName: 'Juan Pérez' },
    schedules: [
      { id: 's1', weekday: 'TUESDAY', startTime: '16:00', endTime: '17:30', location: null },
      { id: 's2', weekday: 'THURSDAY', startTime: '16:00', endTime: '17:30', location: 'Cancha 2' },
    ],
    feePlan: null,
    discountAmount: null,
    discountPercent: null,
    leave: null,
    ...over,
  };
}

describe('F16 · next class', () => {
  it('later today, in progress, then the next day of the week', () => {
    const morning = at('2026-11-17', '09:00');
    const today = nextClass([item()], morning);
    expect(today).toMatchObject({ date: '2026-11-17', now: false, slot: { id: 's1' } });
    expect(today && nextClassWhen(today, morning)).toBe('Hoy');

    const during = at('2026-11-17', '16:30');
    const now = nextClass([item()], during);
    expect(now).toMatchObject({ date: '2026-11-17', now: true });
    expect(now && nextClassWhen(now, during)).toBe('Ahora');

    const evening = at('2026-11-17', '18:00');
    const thursday = nextClass([item()], evening);
    expect(thursday).toMatchObject({ date: '2026-11-19', slot: { id: 's2' } });
    expect(thursday && nextClassWhen(thursday, evening)).toBe('El jueves 19/11');
  });

  it('"Mañana" and the earliest class when two groups meet the same day', () => {
    const monday = at('2026-11-16', '20:00');
    const early = item({
      enrollmentId: 'e2',
      group: { id: 'g2', name: 'Arqueros', category: null, coachName: null },
      schedules: [
        { id: 's9', weekday: 'TUESDAY', startTime: '08:00', endTime: '09:00', location: null },
      ],
    });
    const next = nextClass([item(), early], monday);
    expect(next).toMatchObject({
      date: '2026-11-17',
      slot: { id: 's9' },
      group: { name: 'Arqueros' },
    });
    expect(next && nextClassWhen(next, monday)).toBe('Mañana');
  });

  it('skips paused or ended enrollments, leave days and enrollments not started yet', () => {
    const morning = at('2026-11-17', '09:00');
    expect(nextClass([item({ status: 'PAUSED' })], morning)).toBeNull();
    expect(
      nextClass(
        [item({ leave: { id: 'l1', startDate: '2026-11-15', endDate: '2026-11-20' } })],
        morning,
      ),
    ).toMatchObject({ date: '2026-11-24' });
    expect(nextClass([item({ startDate: '2026-11-19' })], morning)).toMatchObject({
      date: '2026-11-19',
    });
    expect(nextClass([item({ schedules: [] })], morning)).toBeNull();
  });

  it('coach label', () => {
    expect(coachLabel('Juan Pérez')).toBe('Prof. Juan Pérez');
    expect(coachLabel('  Profe Lucho ')).toBe('Profe Lucho');
    expect(coachLabel('Prof. Ana')).toBe('Prof. Ana');
  });
});
