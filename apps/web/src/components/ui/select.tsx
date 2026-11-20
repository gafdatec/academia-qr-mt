import { ChevronDown } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Native select (best on phones and with screen readers), styled like `Input`. */
export function Select({ className, children, ...props }: ComponentProps<'select'>) {
  return (
    <div className="relative">
      <select
        data-slot="select"
        className={cn(
          'block min-h-11 w-full appearance-none rounded-lg border border-field bg-surface py-2 pr-9 pl-3 text-base text-ink',
          'focus-visible:border-focus focus-visible:outline-2 focus-visible:outline-offset-0',
          'aria-invalid:border-danger disabled:cursor-not-allowed disabled:bg-mist',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-accent"
      />
    </div>
  );
}
