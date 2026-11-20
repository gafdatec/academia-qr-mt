import { initials } from '@/lib/people/labels';
import { cn } from '@/lib/utils';

/** Initials placeholder (lists never load photos: each one needs a signed URL). */
export function PersonAvatar({
  person,
  className,
}: {
  person: { firstName: string; lastName: string };
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-bold text-heading',
        className,
      )}
    >
      {initials(person)}
    </span>
  );
}
