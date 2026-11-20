import type { ReactNode } from 'react';
import type { ScreenWidth } from '@/lib/layout/media-query';

const card = 'rounded-xl border border-line bg-surface p-5 xl:p-4';

function Card({ children }: { children: ReactNode }) {
  return <div className={card}>{children}</div>;
}

interface Sections {
  guardians: ReactNode;
  account: ReactNode;
  enrollments: ReactNode;
  billing: ReactNode | null;
  extras: ReactNode | null;
  attendance: ReactNode;
  qr: ReactNode | null;
}

function Column({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-5">{children}</div>;
}

/**
 * F18 · the record's sections by screen width. Below 1280 px the original stacked layout;
 * 1280–1535 px two columns (the family and enrollment on the left, money and attendance on
 * the right); from 1536 px three columns (family · enrollment · money and attendance). Each layout renders every section once and in its
 * reading order (left to right), so keyboard and screen-reader order match what is seen.
 */
export function StudentSections({ width, ...s }: Sections & { width: ScreenWidth }) {
  const optional = (node: ReactNode | null) => (node ? <Card>{node}</Card> : null);
  if (width === 'xwide') {
    return (
      <div
        data-layout="xwide"
        className="grid grid-cols-[minmax(0,4fr)_minmax(0,5fr)_minmax(0,6fr)] items-start gap-5"
      >
        <Column>
          <Card>{s.guardians}</Card>
          <Card>{s.account}</Card>
          {optional(s.qr)}
        </Column>
        <Column>
          <Card>{s.enrollments}</Card>
          {optional(s.extras)}
        </Column>
        <Column>
          {optional(s.billing)}
          <Card>{s.attendance}</Card>
        </Column>
      </div>
    );
  }
  if (width === 'wide') {
    return (
      <div
        data-layout="wide"
        className="grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-start gap-5"
      >
        <Column>
          <Card>{s.enrollments}</Card>
          <Card>{s.guardians}</Card>
          <Card>{s.account}</Card>
          {optional(s.extras)}
          {optional(s.qr)}
        </Column>
        <Column>
          {optional(s.billing)}
          <Card>{s.attendance}</Card>
        </Column>
      </div>
    );
  }
  return (
    <div data-layout="narrow" className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-3">
        <div className={`${card} lg:col-span-2`}>{s.guardians}</div>
        <Card>{s.account}</Card>
      </div>
      <Card>{s.enrollments}</Card>
      {s.billing ? (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className={`${card} lg:col-span-2`}>{s.billing}</div>
          {optional(s.extras)}
        </div>
      ) : null}
      <div className="grid gap-5 lg:grid-cols-3">
        <div className={`${card} lg:col-span-2`}>{s.attendance}</div>
        {optional(s.qr)}
      </div>
    </div>
  );
}
