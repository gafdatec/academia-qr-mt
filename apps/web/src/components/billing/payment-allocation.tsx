'use client';

import { MAX_ADVANCE_PERIODS, type StudentAccountDto } from '@alq/shared';
import type { UseFormReturn } from 'react-hook-form';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { chargeBadge, chargeTitle } from '@/lib/billing/labels';
import {
  type AllocationMode,
  advanceableEnrollments,
  openCharges,
  type PaymentFormData,
  type PaymentFormInput,
} from '@/lib/billing/payment-form';
import { formatMoney } from '@/lib/format';
import { formatCalendarDate } from '@/lib/people/labels';
import { cn } from '@/lib/utils';

type PaymentForm = UseFormReturn<PaymentFormInput, unknown, PaymentFormData>;

const MODES: readonly { value: AllocationMode; label: string; hint: string }[] = [
  {
    value: 'AUTO',
    label: 'Automático',
    hint: 'Paga primero las cuotas más antiguas; lo que sobre queda como saldo a favor.',
  },
  { value: 'CHARGES', label: 'Elegir cuotas', hint: 'Marca qué cuotas paga.' },
  {
    value: 'ADVANCE',
    label: 'Pago adelantado',
    hint: 'Genera y paga los próximos meses de una matrícula.',
  },
];

/** "¿Qué paga?": automatic, chosen charges or N months in advance (decision F8). */
export function PaymentAllocation({
  form,
  account,
}: {
  form: PaymentForm;
  account: StudentAccountDto;
}) {
  const { register, watch, setValue, formState } = form;
  const errors = formState.errors;
  const allocation = watch('allocation');
  const chosen = watch('chargeIds');
  const open = openCharges(account);
  const advanceable = advanceableEnrollments(account);
  const toggle = (chargeId: string, on: boolean) =>
    setValue('chargeIds', on ? [...chosen, chargeId] : chosen.filter((c) => c !== chargeId), {
      shouldValidate: formState.isSubmitted,
    });

  return (
    <div className="space-y-3">
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-ink">¿Qué paga?</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {MODES.map((m) => {
            const disabled =
              (m.value === 'CHARGES' && open.length === 0) ||
              (m.value === 'ADVANCE' && advanceable.length === 0);
            return (
              <label
                key={m.value}
                className={cn(
                  'flex min-h-11 cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm',
                  allocation === m.value ? 'border-heading bg-accent-soft' : 'border-line',
                  disabled && 'cursor-not-allowed opacity-50',
                )}
              >
                <input
                  type="radio"
                  value={m.value}
                  disabled={disabled}
                  className="mt-0.5 accent-primary"
                  {...register('allocation')}
                />
                <span>
                  <span className="block font-semibold">{m.label}</span>
                  <span className="block text-xs text-muted">{m.hint}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {allocation === 'CHARGES' ? (
        <fieldset
          className="space-y-1"
          aria-describedby={errors.chargeIds ? 'pay-charges-error' : undefined}
        >
          <legend className="sr-only">Cuotas a pagar</legend>
          <ul className="max-h-60 divide-y divide-line overflow-y-auto rounded-lg border border-line px-3">
            {open.map((c) => {
              const badge = chargeBadge(c);
              return (
                <li key={c.id}>
                  <Checkbox
                    checked={chosen.includes(c.id)}
                    onChange={(e) => toggle(c.id, e.target.checked)}
                    label={`${chargeTitle(c)} · ${formatMoney(c.balance)}`}
                    hint={`Vence el ${formatCalendarDate(c.dueDate)} · ${badge.label}`}
                  />
                </li>
              );
            })}
          </ul>
          {errors.chargeIds ? (
            <p id="pay-charges-error" className="text-sm font-medium text-danger">
              {errors.chargeIds.message}
            </p>
          ) : null}
        </fieldset>
      ) : null}

      {allocation === 'ADVANCE' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="pay-enrollment" label="Matrícula" error={errors.enrollmentId?.message}>
            {(c) => (
              <Select {...c} {...register('enrollmentId')}>
                <option value="">Elige la matrícula…</option>
                {advanceable.map((e) => (
                  <option key={e.enrollmentId} value={e.enrollmentId}>
                    {e.groupName} · {formatMoney(e.netMonthlyFee ?? '0')} al mes
                  </option>
                ))}
              </Select>
            )}
          </FormField>
          <FormField
            id="pay-periods"
            label="Meses a adelantar"
            hint={`1 a ${MAX_ADVANCE_PERIODS}. Las cuotas pendientes se pagan primero.`}
            error={errors.advancePeriods?.message}
          >
            {(c) => (
              <Input {...c} {...register('advancePeriods')} inputMode="numeric" maxLength={2} />
            )}
          </FormField>
        </div>
      ) : null}
    </div>
  );
}
