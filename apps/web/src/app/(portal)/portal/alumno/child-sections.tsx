import type { ReactNode } from 'react';
import type { ScreenWidth } from '@/lib/layout/media-query';

interface Sections {
  /** Photo, name and "Mostrar código QR". */
  header: ReactNode;
  /** Next class and the status notice (either may be empty). */
  notices: ReactNode;
  schedule: ReactNode;
  attendance: ReactNode;
  /** Guardians only (the API hides money from the STUDENT role). */
  billing: ReactNode | null;
  credits: ReactNode;
  uniform: ReactNode;
}

function Column({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-6">{children}</div>;
}

/**
 * F19 · the child's record in the family portal by screen width. Below 1280 px the phone
 * layout (one column); from 1280 px two columns (decided with the user): QR, next class,
 * schedule, makeup classes and uniform on the left · attendance of the month and payments on
 * the right. Each layout renders every section once and in reading order, so keyboard and
 * screen-reader order match what is seen.
 */
export function ChildSections({ width, ...s }: Sections & { width: ScreenWidth }) {
  if (width === 'narrow') {
    return (
      <div data-layout="narrow" className="space-y-6">
        {s.header}
        {s.notices}
        {s.schedule}
        {s.attendance}
        {s.billing}
        {s.credits}
        {s.uniform}
      </div>
    );
  }
  return (
    <div
      data-layout={width}
      className="grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-start gap-6"
    >
      <Column>
        {s.header}
        {s.notices}
        {s.schedule}
        {s.credits}
        {s.uniform}
      </Column>
      <Column>
        {s.attendance}
        {s.billing}
      </Column>
    </div>
  );
}
