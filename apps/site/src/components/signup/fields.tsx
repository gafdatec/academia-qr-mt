'use client';

import type { ReactNode } from 'react';
import type { FieldErrors, FieldKey, SignupFormState } from '@/lib/signup-form';

/** F32 · small form controls bound to the signup state (label, hint, error under the field). */
export interface Bind {
  state: SignupFormState;
  errors: FieldErrors;
  set: <K extends FieldKey>(key: K, value: SignupFormState[K]) => void;
}

const fid = (k: FieldKey) => `f-${k}`;

function Help({ k, hint, errors }: { k: FieldKey; hint?: ReactNode; errors: FieldErrors }) {
  return (
    <>
      {hint ? (
        <span className="f-hint" id={`${fid(k)}-hint`}>
          {hint}
        </span>
      ) : null}
      {errors[k] ? (
        <span className="f-error" id={`${fid(k)}-error`}>
          {errors[k]}
        </span>
      ) : null}
    </>
  );
}

function describedBy(k: FieldKey, hint: unknown, errors: FieldErrors): string | undefined {
  const ids = [hint ? `${fid(k)}-hint` : '', errors[k] ? `${fid(k)}-error` : ''].filter(Boolean);
  return ids.length ? ids.join(' ') : undefined;
}

type TextKey = {
  [K in FieldKey]: SignupFormState[K] extends string ? K : never;
}[FieldKey];

export function TextField({
  bind,
  k,
  label,
  hint,
  optional,
  full,
  ...input
}: {
  bind: Bind;
  k: TextKey;
  label: string;
  hint?: ReactNode;
  optional?: boolean;
  full?: boolean;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'id' | 'value' | 'onChange'>) {
  const { state, errors, set } = bind;
  return (
    <div className={full ? 'f full' : 'f'}>
      <label htmlFor={fid(k)}>
        {label}
        {optional ? <span className="f-opt">Opcional</span> : null}
      </label>
      <input
        id={fid(k)}
        name={k}
        value={state[k]}
        onChange={(e) => set(k, e.target.value as never)}
        aria-invalid={errors[k] ? true : undefined}
        aria-describedby={describedBy(k, hint, errors)}
        {...input}
      />
      <Help k={k} hint={hint} errors={errors} />
    </div>
  );
}

export function SelectField({
  bind,
  k,
  label,
  options,
  hint,
  full,
}: {
  bind: Bind;
  k: TextKey;
  label: string;
  options: readonly (readonly [string, string])[];
  hint?: ReactNode;
  full?: boolean;
}) {
  const { state, errors, set } = bind;
  return (
    <div className={full ? 'f full' : 'f'}>
      <label htmlFor={fid(k)}>{label}</label>
      <select
        id={fid(k)}
        name={k}
        value={state[k]}
        onChange={(e) => set(k, e.target.value as never)}
        aria-invalid={errors[k] ? true : undefined}
        aria-describedby={describedBy(k, hint, errors)}
      >
        {options.map(([value, text]) => (
          <option key={value} value={value} disabled={value === ''}>
            {text}
          </option>
        ))}
      </select>
      <Help k={k} hint={hint} errors={errors} />
    </div>
  );
}

type BoolKey = {
  [K in FieldKey]: SignupFormState[K] extends boolean ? K : never;
}[FieldKey];

export function CheckField({ bind, k, children }: { bind: Bind; k: BoolKey; children: ReactNode }) {
  const { state, errors, set } = bind;
  return (
    <div className="f full">
      <label className={errors[k] ? 'check bad' : 'check'}>
        <input
          type="checkbox"
          id={fid(k)}
          name={k}
          checked={state[k]}
          onChange={(e) => set(k, e.target.checked)}
          aria-invalid={errors[k] ? true : undefined}
          aria-describedby={describedBy(k, undefined, errors)}
        />
        <span>{children}</span>
      </label>
      <Help k={k} errors={errors} />
    </div>
  );
}

export function Section({
  n,
  title,
  lead,
  children,
}: {
  n: number;
  title: string;
  lead?: string;
  children: ReactNode;
}) {
  return (
    <section className="s-card" aria-labelledby={`s-${n}`} data-reveal>
      <h2 id={`s-${n}`}>
        <span className="s-num">{n}</span>
        {title}
      </h2>
      {lead ? <p className="s-lead">{lead}</p> : null}
      <div className="s-grid">{children}</div>
    </section>
  );
}

export const fieldId = fid;
