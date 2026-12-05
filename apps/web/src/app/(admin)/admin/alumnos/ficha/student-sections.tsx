import type { ReactNode } from 'react';
import type { ScreenWidth } from '@/lib/layout/media-query';
import { cn } from '@/lib/utils';

const card = 'rounded-xl border border-line bg-surface p-5 xl:p-4';

function Card({ children }: { children: ReactNode }) {
  return <div className={card}>{children}</div>;
}

interface Sections {
  enrollments: ReactNode;
  billing: ReactNode | null;
  uniform: ReactNode | null;
  attendance: ReactNode;
  calendar: ReactNode;
}

/**
 * F35 · the record's body by screen width (the family, portal and QR live in the header).
 * Money goes first: on a 1366×768 laptop "Registrar pago" is in view without scrolling (F18).
 * Below 1280 px one column: money, enrollment, the month's calendar, uniform and the attendance
 * log. From 1280 px the work column (money, enrollment, uniform, log) and, on the right, a panel
 * that stays in view while scrolling with the calendar, the month's summary and the makeup
 * classes; from 1536 px that panel gets wider. Every section renders once and in reading order.
 */
export function StudentSections({ width, ...s }: Sections & { width: ScreenWidth }) {
  const optional = (node: ReactNode | null) => (node ? <Card>{node}</Card> : null);
  if (width === 'narrow') {
    return (
      <div data-layout="narrow" className="space-y-5">
        {optional(s.billing)}
        <Card>{s.enrollments}</Card>
        <Card>{s.calendar}</Card>
        {optional(s.uniform)}
        <Card>{s.attendance}</Card>
      </div>
    );
  }
  return (
    <div
      data-layout={width}
      className={cn(
        'grid items-start gap-5',
        width === 'xwide'
          ? 'grid-cols-[minmax(0,1fr)_minmax(0,28rem)]'
          : 'grid-cols-[minmax(0,1fr)_minmax(0,24rem)]',
      )}
    >
      <div className="flex min-w-0 flex-col gap-5">
        {optional(s.billing)}
        <Card>{s.enrollments}</Card>
        {optional(s.uniform)}
        <Card>{s.attendance}</Card>
      </div>
      <aside
        aria-label="Calendario del alumno"
        className={cn(
          card,
          'sticky top-20 max-h-[calc(100dvh-6rem)] min-w-0 overflow-y-auto overscroll-contain',
        )}
      >
        {s.calendar}
      </aside>
    </div>
  );
}
