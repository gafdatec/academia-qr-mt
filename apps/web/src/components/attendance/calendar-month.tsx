'use client';

import type { CalendarDayDto, CalendarEntryDto, StudentCalendarDto } from '@alq/shared';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import {
  CALENDAR_KIND_CHIPS,
  CALENDAR_KIND_LABELS,
  CALENDAR_KIND_LETTERS,
  CALENDAR_LEGEND,
  defaultDay,
  entryTime,
  gridMove,
  monthWeeks,
} from '@/lib/attendance/calendar';
import { formatLongDate } from '@/lib/format';
import { cn } from '@/lib/utils';

const WEEKDAYS = [
  { short: 'L', long: 'lunes' },
  { short: 'M', long: 'martes' },
  { short: 'M', long: 'miércoles' },
  { short: 'J', long: 'jueves' },
  { short: 'V', long: 'viernes' },
  { short: 'S', long: 'sábado' },
  { short: 'D', long: 'domingo' },
] as const;

/** Chips shown inside a day; more classes that day show as "+n". */
const MAX_CHIPS = 3;

function entryText(entry: CalendarEntryDto): string {
  const time = entry.startTime ? ` ${entry.startTime}` : '';
  return `${entry.groupName}${time}: ${CALENDAR_KIND_LABELS[entry.kind]}`;
}

function dayLabel(day: CalendarDayDto, today: string): string {
  const date = `${formatLongDate(day.date)}${day.date === today ? ' (hoy)' : ''}`;
  if (day.entries.length === 0) return `${date}: sin clases`;
  return `${date}: ${day.entries.map(entryText).join('; ')}`;
}

export function KindChip({ entry }: { entry: Pick<CalendarEntryDto, 'kind'> }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-4 items-center justify-center rounded text-[0.625rem] leading-none font-bold',
        CALENDAR_KIND_CHIPS[entry.kind],
      )}
    >
      {CALENDAR_KIND_LETTERS[entry.kind]}
    </span>
  );
}

/**
 * The month as a table of day buttons with one tab stop (like the WAI-ARIA date picker grid):
 * arrows move by day and week, Home/End to the week's edges, PageUp/PageDown change the month. Each day says its classes in its name;
 * the chosen day is spelled out below the grid.
 */
export function CalendarMonth({
  calendar,
  labelledBy,
  onMonth,
  focusOnMount = false,
}: {
  calendar: StudentCalendarDto;
  labelledBy: string;
  onMonth: (delta: -1 | 1) => void;
  /** After PageUp/PageDown the new month takes the focus back (the grid is a new one). */
  focusOnMount?: boolean;
}) {
  const { days, today } = calendar;
  const [selected, setSelected] = useState(() => defaultDay(days, today));
  const grid = useRef<HTMLTableElement>(null);

  const focusDay = (date: string) => {
    grid.current?.querySelector<HTMLButtonElement>(`button[data-date="${date}"]`)?.focus();
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: only when this month's grid appears
  useEffect(() => {
    if (focusOnMount && selected) focusDay(selected);
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!selected) return;
    const move = gridMove(event.key, selected, days);
    if (!move) return;
    event.preventDefault();
    if ('month' in move) {
      onMonth(move.month);
      return;
    }
    setSelected(move.date);
    focusDay(move.date);
  };

  const chosen = days.find((d) => d.date === selected) ?? null;

  return (
    <div className="space-y-3">
      <table
        ref={grid}
        aria-labelledby={labelledBy}
        className="w-full table-fixed border-separate border-spacing-0.5"
      >
        <thead>
          <tr>
            {WEEKDAYS.map((d) => (
              <th
                key={d.long}
                scope="col"
                abbr={d.long}
                className="pb-1 text-center text-xs font-semibold text-muted"
              >
                <span aria-hidden="true">{d.short}</span>
                <span className="sr-only">{d.long}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks(days).map((week) => (
            <tr key={week.find((d) => d)?.date}>
              {week.map((day, i) =>
                day ? (
                  <td key={day.date} className="p-0 align-top">
                    <button
                      type="button"
                      data-date={day.date}
                      tabIndex={day.date === selected ? 0 : -1}
                      aria-label={dayLabel(day, today)}
                      aria-current={day.date === today ? 'date' : undefined}
                      aria-pressed={day.date === selected}
                      onClick={() => setSelected(day.date)}
                      onKeyDown={onKeyDown}
                      className={cn(
                        'flex min-h-11 w-full flex-col items-stretch gap-1 rounded-md p-1 text-left hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-focus',
                        day.date === selected && 'bg-accent-soft ring-1 ring-accent',
                        day.date > today && day.entries.length === 0 && 'text-muted',
                      )}
                    >
                      <span
                        className={cn(
                          'text-xs leading-none tabular-nums',
                          day.date === today
                            ? 'inline-flex size-5 items-center justify-center self-start rounded-full bg-primary font-bold text-on-primary'
                            : 'font-semibold text-ink',
                        )}
                      >
                        {Number(day.date.slice(8))}
                      </span>
                      {day.entries.length > 0 ? (
                        <span className="flex flex-wrap gap-0.5">
                          {day.entries.slice(0, MAX_CHIPS).map((entry) => (
                            <KindChip key={entry.groupId} entry={entry} />
                          ))}
                          {day.entries.length > MAX_CHIPS ? (
                            <span aria-hidden="true" className="text-[0.625rem] text-muted">
                              +{day.entries.length - MAX_CHIPS}
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                    </button>
                  </td>
                ) : (
                  // biome-ignore lint/suspicious/noArrayIndexKey: padding cells have no date
                  <td key={`pad-${i}`} aria-hidden="true" className="p-0" />
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>

      <div aria-live="polite" className="rounded-lg border border-line p-3 text-sm">
        {chosen ? <DayDetail day={chosen} today={today} /> : null}
      </div>

      <ul aria-label="Leyenda del calendario" className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs">
        {CALENDAR_LEGEND.map((kind) => (
          <li key={kind} className="inline-flex items-center gap-1.5 text-muted">
            <KindChip entry={{ kind }} />
            {CALENDAR_KIND_LABELS[kind]}
          </li>
        ))}
      </ul>
    </div>
  );
}

function DayDetail({ day, today }: { day: CalendarDayDto; today: string }) {
  return (
    <div className="space-y-2">
      <p className="font-semibold text-heading first-letter:uppercase">
        {formatLongDate(day.date)}
        {day.date === today ? ' · hoy' : ''}
      </p>
      {day.entries.length === 0 ? (
        <p className="text-muted">Sin clases este día.</p>
      ) : (
        <ul className="space-y-1.5">
          {day.entries.map((entry) => (
            <li key={entry.groupId} className="flex items-start gap-2">
              <span className="mt-0.5">
                <KindChip entry={entry} />
              </span>
              <span className="min-w-0">
                <span className="font-semibold text-ink">{CALENDAR_KIND_LABELS[entry.kind]}</span>
                <span className="text-muted">
                  {' '}
                  · {entry.groupName} · {entryTime(entry.startTime)}
                </span>
                {entry.kind === 'CANCELLED' && entry.reason ? (
                  <span className="block text-muted">Motivo: {entry.reason}</span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
