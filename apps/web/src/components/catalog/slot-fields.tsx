'use client';

import { WEEKDAYS } from '@alq/shared';
import type { FieldError, UseFormRegisterReturn } from 'react-hook-form';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { WEEKDAY_LABELS } from '@/lib/catalog/labels';

interface SlotErrors {
  weekday?: FieldError;
  startTime?: FieldError;
  endTime?: FieldError;
  location?: FieldError;
}

/** Day + start/end (Lima wall clock) + optional place of one weekly class. */
export function SlotFields({
  idPrefix,
  register,
  errors,
}: {
  idPrefix: string;
  register: (name: 'weekday' | 'startTime' | 'endTime' | 'location') => UseFormRegisterReturn;
  errors: SlotErrors | undefined;
}) {
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <div className="grid gap-3 sm:grid-cols-[1.2fr_1fr_1fr]">
      <FormField id={id('weekday')} label="Día" error={errors?.weekday?.message}>
        {(c) => (
          <Select {...c} {...register('weekday')}>
            {WEEKDAYS.map((d) => (
              <option key={d} value={d}>
                {WEEKDAY_LABELS[d]}
              </option>
            ))}
          </Select>
        )}
      </FormField>
      <FormField id={id('start')} label="Inicio" error={errors?.startTime?.message}>
        {(c) => <Input {...c} {...register('startTime')} type="time" step={60} />}
      </FormField>
      <FormField id={id('end')} label="Fin" error={errors?.endTime?.message}>
        {(c) => <Input {...c} {...register('endTime')} type="time" step={60} />}
      </FormField>
      <div className="sm:col-span-3">
        <FormField
          id={id('location')}
          label="Lugar"
          optional
          hint="Por ejemplo: Cancha 2"
          error={errors?.location?.message}
        >
          {(c) => <Input {...c} {...register('location')} maxLength={80} autoComplete="off" />}
        </FormField>
      </div>
    </div>
  );
}
