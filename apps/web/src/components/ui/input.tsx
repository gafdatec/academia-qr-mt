import { type ComponentProps, useId } from 'react';
import { cn } from '@/lib/utils';

const FIELD = cn(
  'block min-h-11 w-full rounded-lg border border-field bg-surface px-3 text-base text-ink placeholder:text-muted/70',
  'focus-visible:border-focus focus-visible:outline-2 focus-visible:outline-offset-0',
  'aria-invalid:border-danger aria-invalid:focus-visible:outline-danger',
  'disabled:cursor-not-allowed disabled:bg-mist',
);

/**
 * Text field. F20: `suffix` shows the unit inside the field ("min", "días") so the label stays
 * short; the unit is added to `aria-describedby`, so screen readers still hear it.
 */
export function Input({
  className,
  type = 'text',
  suffix,
  'aria-describedby': describedBy,
  ...props
}: ComponentProps<'input'> & { suffix?: string }) {
  const id = useId();
  if (!suffix) {
    return (
      <input
        type={type}
        data-slot="input"
        aria-describedby={describedBy}
        className={cn(FIELD, className)}
        {...props}
      />
    );
  }
  const suffixId = `${id}-suffix`;
  return (
    <div className="relative" data-slot="input-group">
      <input
        type={type}
        data-slot="input"
        aria-describedby={[describedBy, suffixId].filter(Boolean).join(' ')}
        className={cn(FIELD, 'pr-14', className)}
        {...props}
      />
      <span
        id={suffixId}
        className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm font-medium text-muted"
      >
        {suffix}
      </span>
    </div>
  );
}
