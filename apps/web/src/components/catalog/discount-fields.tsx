'use client';

import { centsToMoney, type FeePlanRef, moneyToCents } from '@alq/shared';
import { useFormContext, useWatch } from 'react-hook-form';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import type { EnrollmentPlanFormInput } from '@/lib/catalog/enrollment-form';
import { BILLING_MODE_LABELS, netCents } from '@/lib/catalog/labels';
import { formatMoney } from '@/lib/format';

type Host = EnrollmentPlanFormInput;

const MONEY = /^\d{1,5}([.,]\d{1,2})?$/;

/** Plan + discount (% or S/, B10) with the resulting monthly fee. */
export function DiscountFields({
  idPrefix,
  plans,
  loading,
}: {
  idPrefix: string;
  /** Active plans of the enrollment's site (+ its current plan if it was archived). */
  plans: readonly FeePlanRef[];
  loading: boolean;
}) {
  const { register, formState, control } = useFormContext<Host>();
  const { errors } = formState;
  const [planId, kind, percent, amount] = useWatch({
    control,
    name: ['feePlanId', 'discountKind', 'discountPercent', 'discountAmount'],
  });
  const plan = plans.find((p) => p.id === planId) ?? null;
  const id = (name: string) => `${idPrefix}-${name}`;

  const discount = {
    discountPercent: kind === 'PERCENT' && /^\d{1,3}$/.test(percent) ? Number(percent) : 0,
    discountAmount:
      kind === 'AMOUNT' && MONEY.test(amount.trim()) ? amount.trim().replace(',', '.') : '0',
  };
  const net = plan ? netCents(plan.amount, discount) : null;

  return (
    <div className="space-y-4">
      <FormField
        id={id('plan')}
        label="Plan de cuota"
        hint={
          plan
            ? BILLING_MODE_LABELS[plan.billingMode]
            : 'Sin plan no se generan cuotas para esta matrícula.'
        }
        error={errors.feePlanId?.message}
      >
        {(c) => (
          <Select {...c} {...register('feePlanId')} disabled={loading}>
            <option value="">{loading ? 'Cargando planes…' : 'Sin plan (no se cobra)'}</option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {formatMoney(p.amount)}
              </option>
            ))}
          </Select>
        )}
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id={id('kind')} label="Descuento" error={errors.discountKind?.message}>
          {(c) => (
            <Select {...c} {...register('discountKind')}>
              <option value="NONE">Sin descuento</option>
              <option value="PERCENT">Porcentaje (%)</option>
              <option value="AMOUNT">Monto fijo (S/)</option>
            </Select>
          )}
        </FormField>
        {kind === 'PERCENT' ? (
          <FormField
            id={id('percent')}
            label="Porcentaje"
            hint="50 = media beca, 100 = beca completa"
            error={errors.discountPercent?.message}
          >
            {(c) => (
              <Input
                {...c}
                {...register('discountPercent')}
                inputMode="numeric"
                maxLength={3}
                suffix="%"
              />
            )}
          </FormField>
        ) : null}
        {kind === 'AMOUNT' ? (
          <FormField
            id={id('amount')}
            label="Monto a descontar (S/)"
            error={errors.discountAmount?.message}
          >
            {(c) => (
              <Input {...c} {...register('discountAmount')} inputMode="decimal" maxLength={8} />
            )}
          </FormField>
        ) : null}
      </div>
      {kind !== 'NONE' ? (
        <FormField
          id={id('reason')}
          label="Motivo del descuento"
          hint="Queda en la auditoría. Por ejemplo: hermano inscrito, beca deportiva."
          error={errors.discountReason?.message}
        >
          {(c) => <Input {...c} {...register('discountReason')} maxLength={200} />}
        </FormField>
      ) : null}
      {plan && net !== null ? (
        <p className="rounded-lg bg-accent-soft px-3 py-2 text-sm text-heading" aria-live="polite">
          Cuota mensual: <strong>{formatMoney(plan.amount)}</strong>
          {net !== moneyToCents(plan.amount) ? (
            <>
              {' '}
              → con descuento <strong>{formatMoney(centsToMoney(net))}</strong>
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
