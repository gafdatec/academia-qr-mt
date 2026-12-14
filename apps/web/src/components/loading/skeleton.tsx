import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** F38 (M1) · one grey block with a soft shine (flat with reduced motion, loading.css). */
export function Skeleton({ className, style }: { className?: string; style?: CSSProperties }) {
  return <div className={cn('alq-skeleton rounded-md', className)} style={style} />;
}

/**
 * Wrapper of every skeleton: one `status` region whose name is the loading message (the same
 * text the spinners had, so screen readers and tests keep it), `aria-busy`, and the blocks
 * hidden from assistive technology. It fades in only after 150 ms.
 */
export function LoadingRegion({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div role="status" aria-busy="true" className={cn('alq-loading-in', className)}>
      <span className="sr-only">{label}</span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}
