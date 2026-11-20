import type { LucideIcon } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { cn } from '@/lib/utils';

/**
 * F20: the one way to title a block of fields inside a dialog or form (replaces the three
 * legend styles). A real fieldset named by its legend; the legend floats so it lays out like a
 * normal heading (no border notch). `panel` paints it as a soft card (used for the second
 * column of a two-column dialog so both columns read as the same height). `level="sub"` is a
 * smaller title for a group nested inside a section.
 */
export function FormSection({
  title,
  icon: Icon,
  description,
  panel = false,
  level = 'section',
  className,
  children,
}: {
  title: string;
  icon?: LucideIcon;
  description?: ReactNode;
  panel?: boolean;
  level?: 'section' | 'sub';
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  const descriptionId = description ? `${id}-description` : undefined;
  return (
    <fieldset
      aria-describedby={descriptionId}
      data-slot="form-section"
      className={cn('min-w-0', panel && 'rounded-xl border border-line bg-mist/60 p-4', className)}
    >
      <legend
        className={cn(
          'float-left w-full',
          level === 'section'
            ? 'flex items-center gap-2 text-xs font-bold tracking-wider text-heading uppercase'
            : 'text-sm font-semibold text-muted',
        )}
      >
        {Icon ? <Icon aria-hidden="true" className="size-4 shrink-0 text-accent" /> : null}
        {title}
      </legend>
      <div className={cn('clear-both', level === 'section' ? 'space-y-4 pt-4' : 'space-y-3 pt-3')}>
        {description ? (
          <p id={descriptionId} className="-mt-2 text-sm text-muted">
            {description}
          </p>
        ) : null}
        {children}
      </div>
    </fieldset>
  );
}

/** F20: the same title as `FormSection`, for read-only blocks (details dialogs). */
export function SectionTitle({
  id,
  icon: Icon,
  children,
}: {
  id?: string;
  icon?: LucideIcon;
  children: ReactNode;
}) {
  return (
    <h3
      id={id}
      className="flex items-center gap-2 text-xs font-bold tracking-wider text-heading uppercase"
    >
      {Icon ? <Icon aria-hidden="true" className="size-4 shrink-0 text-accent" /> : null}
      {children}
    </h3>
  );
}
