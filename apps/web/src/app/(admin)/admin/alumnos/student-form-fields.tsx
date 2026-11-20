'use client';

import { DOCUMENT_TYPES, type MeSite } from '@alq/shared';
import { useFormContext } from 'react-hook-form';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { DOCUMENT_TYPE_LABELS } from '@/lib/people/labels';
import type { StudentCreateFormInput } from '@/lib/people/student-form';

/** Fields shared by the create and edit forms. */
type StudentFieldsHost = Pick<
  StudentCreateFormInput,
  | 'siteId'
  | 'firstName'
  | 'lastName'
  | 'documentType'
  | 'documentNumber'
  | 'birthDate'
  | 'enrollmentDate'
  | 'notes'
>;

export function StudentFormFields({
  idPrefix,
  sites,
  siteHint,
}: {
  idPrefix: string;
  /** Sites the admin may choose (from `/me`; the API checks the scope again). */
  sites: readonly MeSite[];
  siteHint?: string;
}) {
  const { register, formState } = useFormContext<StudentFieldsHost>();
  const { errors } = formState;
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <div className="space-y-4">
      <FormField id={id('site')} label="Local" hint={siteHint} error={errors.siteId?.message}>
        {(c) => (
          <Select {...c} {...register('siteId')}>
            <option value="">Elige el local…</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} · {s.name}
              </option>
            ))}
          </Select>
        )}
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id={id('first-name')} label="Nombres" error={errors.firstName?.message}>
          {(c) => <Input {...c} {...register('firstName')} autoComplete="off" />}
        </FormField>
        <FormField id={id('last-name')} label="Apellidos" error={errors.lastName?.message}>
          {(c) => <Input {...c} {...register('lastName')} autoComplete="off" />}
        </FormField>
        <FormField id={id('doc-type')} label="Documento" error={errors.documentType?.message}>
          {(c) => (
            <Select {...c} {...register('documentType')}>
              {DOCUMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {DOCUMENT_TYPE_LABELS[t]}
                </option>
              ))}
            </Select>
          )}
        </FormField>
        <FormField
          id={id('doc-number')}
          label="Número de documento"
          hint="Será su usuario si se le crea cuenta del portal."
          error={errors.documentNumber?.message}
        >
          {(c) => <Input {...c} {...register('documentNumber')} autoComplete="off" />}
        </FormField>
        <FormField id={id('birth')} label="Fecha de nacimiento" error={errors.birthDate?.message}>
          {(c) => <Input {...c} {...register('birthDate')} type="date" />}
        </FormField>
        <FormField
          id={id('enrollment')}
          label="Fecha de inscripción"
          error={errors.enrollmentDate?.message}
        >
          {(c) => <Input {...c} {...register('enrollmentDate')} type="date" />}
        </FormField>
      </div>
      <FormField
        id={id('notes')}
        label="Observaciones"
        optional
        hint="Solo las ve el personal (salud, autorizaciones, contacto de emergencia)."
        error={errors.notes?.message}
      >
        {(c) => (
          <textarea
            {...c}
            {...register('notes')}
            rows={3}
            maxLength={1000}
            className="block w-full rounded-lg border border-field bg-surface px-3 py-2 text-base text-ink focus-visible:border-focus focus-visible:outline-2 aria-invalid:border-danger"
          />
        )}
      </FormField>
    </div>
  );
}
