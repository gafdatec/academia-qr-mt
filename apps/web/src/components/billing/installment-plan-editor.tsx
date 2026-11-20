'use client';

import { centsToMoney, INSTALLMENT_MAX_PARTS, INSTALLMENT_MIN_PARTS } from '@alq/shared';
import { Plus, Trash2 } from 'lucide-react';
import { FilterChips } from '@/components/filter-chips';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  type PlanContext,
  type PlanDraft,
  type PlanPreset,
  paidPerPart,
  planBounds,
  presetParts,
  presetsFor,
} from '@/lib/billing/installment-plan';
import { formatMoney } from '@/lib/format';
import { formatCalendarDate } from '@/lib/people/labels';

/**
 * Parts of a payment plan (pago a cuenta): shortcuts first, then each part's amount and date,
 * editable. Controlled: the parent keeps the draft and checks it with `checkPlanDraft`.
 */
export function InstallmentPlanEditor({
  idPrefix,
  ctx,
  value,
  onChange,
  error,
}: {
  idPrefix: string;
  ctx: PlanContext;
  value: PlanDraft;
  onChange: (draft: PlanDraft) => void;
  /** Problem from `checkPlanDraft` (shown under the parts). */
  error?: { message: string; part?: number } | null;
}) {
  const { first, last } = planBounds(ctx);
  const paid = paidPerPart(value.parts, ctx.paidCents);
  const choose = (preset: PlanPreset) =>
    onChange({
      ...value,
      preset,
      parts: preset === 'CUSTOM' ? value.parts : presetParts(preset, ctx),
    });
  const edit = (index: number, change: Partial<PlanDraft['parts'][number]>) =>
    onChange({
      ...value,
      preset: 'CUSTOM',
      parts: value.parts.map((p, i) => (i === index ? { ...p, ...change } : p)),
    });
  const add = () => {
    const prev = value.parts.at(-1)?.dueDate ?? first;
    onChange({
      ...value,
      preset: 'CUSTOM',
      parts: [...value.parts, { amount: '', dueDate: prev }],
    });
  };
  const remove = (index: number) =>
    onChange({ ...value, preset: 'CUSTOM', parts: value.parts.filter((_, i) => i !== index) });

  return (
    <div className="space-y-3">
      <FilterChips
        legend="Forma de pago"
        options={presetsFor(ctx)}
        value={value.preset}
        onChange={choose}
      />
      <ol className="space-y-2" aria-label="Partes del cronograma">
        {value.parts.map((part, i) => {
          const covered = paid[i] ?? 0;
          const rowError = error?.part === i;
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: parts have no id; the position is the part number.
              key={i}
              className="grid grid-cols-[auto_1fr_1fr_auto] items-end gap-2 rounded-lg border border-line p-2 data-[error=true]:border-danger"
              data-error={rowError}
            >
              <span className="pb-3 text-sm font-semibold text-heading">{i + 1}.</span>
              <div className="space-y-1">
                <Label htmlFor={`${idPrefix}-amount-${i}`}>Monto (S/)</Label>
                <Input
                  id={`${idPrefix}-amount-${i}`}
                  value={part.amount}
                  inputMode="decimal"
                  maxLength={9}
                  aria-invalid={rowError}
                  onChange={(e) => edit(i, { amount: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`${idPrefix}-date-${i}`}>Vence el</Label>
                <Input
                  id={`${idPrefix}-date-${i}`}
                  type="date"
                  value={part.dueDate}
                  min={first}
                  max={last}
                  aria-invalid={rowError}
                  onChange={(e) => edit(i, { dueDate: e.target.value })}
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Quitar la parte ${i + 1}`}
                disabled={value.parts.length <= INSTALLMENT_MIN_PARTS}
                onClick={() => remove(i)}
              >
                <Trash2 aria-hidden="true" />
              </Button>
              {covered > 0 ? (
                <p className="col-span-4 text-xs text-success">
                  Cubierta con lo ya pagado: {formatMoney(centsToMoney(covered))}
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>
      {error ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {error.message}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={value.parts.length >= INSTALLMENT_MAX_PARTS}
          onClick={add}
        >
          <Plus aria-hidden="true" />
          Agregar parte
        </Button>
        <p className="text-xs text-muted">
          De {INSTALLMENT_MIN_PARTS} a {INSTALLMENT_MAX_PARTS} partes, entre el{' '}
          {formatCalendarDate(first)} y el {formatCalendarDate(last)}.
        </p>
      </div>
      <FormField
        id={`${idPrefix}-note`}
        label="Nota del acuerdo"
        optional
        hint="Ejemplo: la mamá paga el resto con su sueldo de fin de mes."
      >
        {(c) => (
          <Input
            {...c}
            value={value.note}
            maxLength={200}
            onChange={(e) => onChange({ ...value, note: e.target.value })}
          />
        )}
      </FormField>
    </div>
  );
}
