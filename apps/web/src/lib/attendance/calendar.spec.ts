import { CALENDAR_ENTRY_KINDS, type CalendarDayDto } from '@alq/shared';
import { describe, expect, it } from 'vitest';
import {
  CALENDAR_KIND_LABELS,
  CALENDAR_KIND_LETTERS,
  CALENDAR_LEGEND,
  calendarRange,
  defaultDay,
  formatMonthTitle,
  formatRate,
  gridMove,
  isoWeekday,
  monthOf,
  monthWeeks,
  shiftMonth,
} from './calendar';

const days = (month: string, count: number): CalendarDayDto[] =>
  Array.from({ length: count }, (_, i) => ({
    date: `${month}-${String(i + 1).padStart(2, '0')}`,
    entries: [],
  }));

describe('F35 · calendar helpers', () => {
  it('shifts months across years', () => {
    expect(monthOf('2026-12-05')).toBe('2026-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', -36)).toBe('2023-12');
    expect(shiftMonth('2026-12', 3)).toBe('2027-03');
  });

  it('allows the same months as the API (−36 … +3 from the Lima month)', () => {
    expect(calendarRange('2026-12-05')).toEqual({ min: '2023-12', max: '2027-03' });
  });

  it('lays a month out in weeks starting on Monday', () => {
    // December 2026 starts on a Tuesday and ends on a Thursday
    expect(isoWeekday('2026-12-01')).toBe(2);
    const weeks = monthWeeks(days('2026-12', 31));
    expect(weeks).toHaveLength(5);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[0]?.[0]).toBeNull();
    expect(weeks[0]?.[1]?.date).toBe('2026-12-01');
    expect(weeks[4]?.[3]?.date).toBe('2026-12-31');
    expect(weeks[4]?.[6]).toBeNull();
    // February 2027 starts on a Monday: four full weeks, no padding
    expect(monthWeeks(days('2027-02', 28))).toHaveLength(4);
    expect(monthWeeks([])).toEqual([]);
  });

  it('opens on today, else on the first day with classes, else on day 1', () => {
    const month = days('2026-11', 30);
    expect(defaultDay(month, '2026-11-11')).toBe('2026-11-11');
    const withClass = month.map((d) =>
      d.date === '2026-11-03'
        ? {
            ...d,
            entries: [{ groupId: 'g', groupName: 'G', startTime: null, kind: 'ABSENT' as const }],
          }
        : d,
    );
    expect(defaultDay(withClass, '2026-12-05')).toBe('2026-11-03');
    expect(defaultDay(month, '2026-12-05')).toBe('2026-11-01');
    expect(defaultDay([], '2026-12-05')).toBeNull();
  });

  it('moves with the keyboard inside the month and asks for another month on PageUp/Down', () => {
    const month = days('2026-12', 31);
    expect(gridMove('ArrowRight', '2026-12-05', month)).toEqual({ date: '2026-12-06' });
    expect(gridMove('ArrowDown', '2026-12-05', month)).toEqual({ date: '2026-12-12' });
    expect(gridMove('ArrowUp', '2026-12-03', month)).toEqual({ date: '2026-12-01' });
    expect(gridMove('ArrowDown', '2026-12-29', month)).toEqual({ date: '2026-12-31' });
    // 2026-12-09 is a Wednesday: Home → Monday 7, End → Sunday 13
    expect(gridMove('Home', '2026-12-09', month)).toEqual({ date: '2026-12-07' });
    expect(gridMove('End', '2026-12-09', month)).toEqual({ date: '2026-12-13' });
    expect(gridMove('PageUp', '2026-12-09', month)).toEqual({ month: -1 });
    expect(gridMove('PageDown', '2026-12-09', month)).toEqual({ month: 1 });
    expect(gridMove('Enter', '2026-12-09', month)).toBeNull();
  });

  it('names months and rates in es-PE', () => {
    expect(formatMonthTitle('2026-12')).toBe('Diciembre 2026');
    expect(formatMonthTitle('2027-01')).toBe('Enero 2027');
    expect(formatRate(85.7)).toBe('85.7 %');
    expect(formatRate(100)).toBe('100 %');
  });

  it('has a label for every kind, a letter for every kind but the scheduled one, and a full legend', () => {
    for (const kind of CALENDAR_ENTRY_KINDS) {
      expect(CALENDAR_KIND_LABELS[kind].length).toBeGreaterThan(3);
      expect(CALENDAR_KIND_LETTERS[kind].length).toBe(kind === 'SCHEDULED' ? 0 : 1);
    }
    expect([...CALENDAR_LEGEND].sort()).toEqual([...CALENDAR_ENTRY_KINDS].sort());
    const letters = CALENDAR_ENTRY_KINDS.map((k) => CALENDAR_KIND_LETTERS[k]).filter(Boolean);
    expect(new Set(letters).size).toBe(letters.length);
  });
});
