import type { AttendancePersonRef } from '@alq/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { fullName } from '@/lib/people/labels';
import { studentRecordHref } from '@/lib/people/record-links';
import { cn } from '@/lib/utils';

/** Shared frame of the scanner answers (online and offline). */
export function StudentLine({ student }: { student: AttendancePersonRef }) {
  return (
    <Link
      href={studentRecordHref(student.id)}
      className="text-lg font-bold break-words text-heading underline-offset-2 hover:underline"
    >
      {fullName(student)}
    </Link>
  );
}

export const TONES = {
  success: 'border-success/40 bg-success-soft text-success',
  warning: 'border-warning/40 bg-warning-soft text-warning',
  danger: 'border-danger/40 bg-danger-soft text-danger',
  neutral: 'border-focus/30 bg-accent-soft text-heading',
} as const;

export function Card({
  tone,
  icon,
  title,
  children,
}: {
  tone: keyof typeof TONES;
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className={cn('space-y-3 rounded-2xl border-2 p-4', TONES[tone])}>
      <h2 className="flex items-center gap-2 text-lg font-bold [&_svg]:size-6">
        {icon}
        {title}
      </h2>
      <div className="space-y-3 text-ink">{children}</div>
    </section>
  );
}
