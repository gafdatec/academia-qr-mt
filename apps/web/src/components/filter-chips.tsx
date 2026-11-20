import { cn } from '@/lib/utils';

/** Small toggle group of filters (one value at a time). */
export function FilterChips<T extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="flex flex-wrap gap-1.5">
      <legend className="sr-only">{legend}</legend>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'inline-flex min-h-9 pointer-coarse:min-h-11 items-center rounded-full border px-3 text-sm font-semibold',
            value === option.value
              ? 'border-primary bg-primary text-on-primary'
              : 'border-line bg-surface text-heading hover:bg-accent-soft',
          )}
        >
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}
