'use client';

import { MAX_GROUP_CAPACITY } from '@alq/shared';
import { useFormContext } from 'react-hook-form';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import type { GroupEditFormInput } from '@/lib/catalog/group-form';

type GroupFieldsHost = Pick<
  GroupEditFormInput,
  'name' | 'category' | 'minBirthYear' | 'maxBirthYear' | 'coachName' | 'capacity'
>;

/** Fields shared by the create and edit forms (schedules live apart). */
export function GroupFormFields({ idPrefix }: { idPrefix: string }) {
  const { register, formState } = useFormContext<GroupFieldsHost>();
  const { errors } = formState;
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormField
        id={id('name')}
        label="Nombre del grupo"
        hint="Por ejemplo: Sub-10 tarde"
        error={errors.name?.message}
      >
        {(c) => <Input {...c} {...register('name')} maxLength={80} autoComplete="off" />}
      </FormField>
      <FormField
        id={id('category')}
        label="Categoría"
        optional
        hint="Por ejemplo: Sub-10"
        error={errors.category?.message}
      >
        {(c) => <Input {...c} {...register('category')} maxLength={40} autoComplete="off" />}
      </FormField>
      <FormField
        id={id('min-year')}
        label="Nacidos desde (año)"
        optional
        hint="Define la categoría por año de nacimiento."
        error={errors.minBirthYear?.message}
      >
        {(c) => <Input {...c} {...register('minBirthYear')} inputMode="numeric" maxLength={4} />}
      </FormField>
      <FormField
        id={id('max-year')}
        label="Nacidos hasta (año)"
        optional
        error={errors.maxBirthYear?.message}
      >
        {(c) => <Input {...c} {...register('maxBirthYear')} inputMode="numeric" maxLength={4} />}
      </FormField>
      <FormField id={id('coach')} label="Profesor" optional error={errors.coachName?.message}>
        {(c) => <Input {...c} {...register('coachName')} maxLength={120} autoComplete="off" />}
      </FormField>
      <FormField
        id={id('capacity')}
        label="Cupos"
        optional
        hint={`Vacío = sin límite (máx. ${MAX_GROUP_CAPACITY}). Las matrículas pausadas ocupan cupo.`}
        error={errors.capacity?.message}
      >
        {(c) => <Input {...c} {...register('capacity')} inputMode="numeric" maxLength={3} />}
      </FormField>
    </div>
  );
}
