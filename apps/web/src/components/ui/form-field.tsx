import type { ReactNode } from 'react';
import { Label } from './label';

/**
 * Label + control + hint + error, wired for screen readers. The control receives
 * `id`, `aria-invalid` and `aria-describedby` through the render prop.
 * F20: `optional` shows a grey "Opcional" tag at the right of the label instead of writing
 * "(opcional)" in it; screen readers still hear "<label> (opcional)" (visually hidden text), so
 * the accessible name is the same as before. Labels are kept to one line so the controls of a
 * row line up.
 */
export function FormField({
  id,
  label,
  optional = false,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  optional?: boolean;
  hint?: ReactNode;
  error?: string;
  children: (control: {
    id: string;
    'aria-invalid': boolean;
    'aria-describedby': string | undefined;
  }) => ReactNode;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;
  return (
    <div className="space-y-1.5" data-slot="form-field">
      <div className="flex min-h-5 items-end justify-between gap-2">
        <Label htmlFor={id}>
          {label}
          {optional ? <span className="sr-only"> (opcional)</span> : null}
        </Label>
        {optional ? (
          <span
            aria-hidden="true"
            className="shrink-0 rounded-md bg-mist px-1.5 py-0.5 text-xs font-medium text-muted"
          >
            Opcional
          </span>
        ) : null}
      </div>
      {children({ id, 'aria-invalid': Boolean(error), 'aria-describedby': describedBy })}
      {error ? (
        <p id={errorId} className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
      {hint ? (
        <div id={hintId} className="text-sm text-muted">
          {hint}
        </div>
      ) : null}
    </div>
  );
}
