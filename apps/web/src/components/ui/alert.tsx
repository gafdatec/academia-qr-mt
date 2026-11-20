import { CircleAlert, CircleCheck, Info } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

const TONES = {
  error: { box: 'border-danger/30 bg-danger-soft text-danger', Icon: CircleAlert },
  success: { box: 'border-success/30 bg-success-soft text-success', Icon: CircleCheck },
  info: { box: 'border-focus/30 bg-accent-soft text-heading', Icon: Info },
} as const;

/** Inline message. Errors use role="alert" so screen readers announce them at once. */
export function Alert({
  tone,
  children,
  className,
}: {
  tone: keyof typeof TONES;
  children: ReactNode;
  className?: string;
}) {
  const { box, Icon } = TONES[tone];
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn('flex gap-3 rounded-lg border px-3 py-3 text-sm', box, className)}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 space-y-1">{children}</div>
    </div>
  );
}
