'use client';

import { DOCUMENT_TYPES, GUARDIAN_RELATIONSHIPS } from '@alq/shared';
import { IdCard, Search } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { type GuardianEntryInput, lookupDocument } from '@/lib/people/guardian-entry';
import { useGuardianLookup } from '@/lib/people/guardians-api';
import { DOCUMENT_TYPE_LABELS, RELATIONSHIP_LABELS } from '@/lib/people/labels';
import { DOCUMENT_RULES } from '@/lib/people/person-fields';

/** Any form that nests one guardian entry under `guardian`. */
export interface GuardianEntryHost {
  guardian: GuardianEntryInput;
}

/**
 * Document lookup + link fields (+ the new guardian's data when the lookup finds nobody).
 * Must be rendered inside a `FormProvider` whose values have a `guardian` entry.
 */
export function GuardianEntryFields({
  idPrefix,
  showPrimary = false,
}: {
  idPrefix: string;
  showPrimary?: boolean;
}) {
  const form = useFormContext<GuardianEntryHost>();
  const { register, setValue, setError, clearErrors } = form;
  const errors = form.formState.errors.guardian;
  const [mode, foundName, documentType, documentNumber] = useWatch({
    control: form.control,
    name: [
      'guardian.mode',
      'guardian.foundName',
      'guardian.documentType',
      'guardian.documentNumber',
    ],
  });
  const lookup = useGuardianLookup();
  const { reset: resetLookup } = lookup;
  const id = (name: string) => `${idPrefix}-${name}`;

  /** A new document invalidates the previous lookup (typed data of a new guardian stays). */
  const backToPending = () => {
    setValue('guardian.mode', 'pending');
    setValue('guardian.foundName', '');
    resetLookup();
  };

  const search = () => {
    const doc = lookupDocument(documentType, documentNumber);
    if (!doc) {
      setError('guardian.documentNumber', { message: DOCUMENT_RULES[documentType] });
      return;
    }
    clearErrors('guardian.documentNumber');
    lookup.mutate(doc, {
      onSuccess: (answer) => {
        const person = answer.guardian;
        setValue('guardian.mode', answer.found ? 'existing' : 'new');
        setValue('guardian.foundName', person ? `${person.firstName} ${person.lastName}` : '');
      },
    });
  };

  const onDocumentKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault(); // Enter searches instead of submitting the whole form
      search();
    }
  };

  return (
    <div className="space-y-4">
      {/* F20: one-line labels, so the select, the field and "Buscar" line up without margin
          hacks. */}
      <div className="grid gap-3 sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] sm:items-start">
        <FormField id={id('doc-type')} label="Documento" error={errors?.documentType?.message}>
          {(c) => (
            <Select {...c} {...register('guardian.documentType', { onChange: backToPending })}>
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
          error={errors?.documentNumber?.message}
        >
          {(c) => (
            <Input
              {...c}
              {...register('guardian.documentNumber', { onChange: backToPending })}
              aria-label="Número de documento del apoderado"
              inputMode={documentType === 'DNI' ? 'numeric' : 'text'}
              autoComplete="off"
              onKeyDown={onDocumentKey}
            />
          )}
        </FormField>
        {/* Same 20 px label row as the fields, so the button lines up with the inputs even
            when an error shows under one of them. */}
        <div className="space-y-1.5">
          <span aria-hidden="true" className="hidden min-h-5 sm:block" />
          <Button
            type="button"
            variant="secondary"
            className="w-full sm:w-auto"
            disabled={lookup.isPending}
            onClick={search}
          >
            {lookup.isPending ? <Spinner /> : <Search aria-hidden="true" />}
            Buscar
          </Button>
        </div>
      </div>

      {lookup.isError ? <Alert tone="error">{errorMessage(lookup.error)}</Alert> : null}
      {mode === 'pending' && !lookup.isError ? (
        <div className="flex items-start gap-3 rounded-lg border border-dashed border-field px-4 py-4 text-sm text-muted">
          <IdCard aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-accent" />
          <p>
            Busca al apoderado por su documento. Si aún no está registrado, podrás registrarlo aquí
            mismo.
          </p>
        </div>
      ) : null}
      {mode === 'existing' ? (
        <Alert tone="success">
          <p>
            Apoderado registrado: <strong>{foundName}</strong>. Se vinculará con su documento; sus
            datos se editan desde su ficha.
          </p>
        </Alert>
      ) : null}
      {mode === 'new' ? <NewGuardianFields idPrefix={idPrefix} /> : null}

      <FormField id={id('relationship')} label="Parentesco" error={errors?.relationship?.message}>
        {(c) => (
          <Select {...c} {...register('guardian.relationship')}>
            <option value="">Elige…</option>
            {GUARDIAN_RELATIONSHIPS.map((r) => (
              <option key={r} value={r}>
                {RELATIONSHIP_LABELS[r]}
              </option>
            ))}
          </Select>
        )}
      </FormField>
      <div>
        <Checkbox
          {...register('guardian.receivesNotifications')}
          label="Recibe los avisos de este alumno"
          hint="Asistencia y pagos, por la app y por correo."
        />
        {showPrimary ? (
          <Checkbox
            {...register('guardian.isPrimary')}
            label="Apoderado principal"
            hint="Reemplaza al principal actual."
          />
        ) : null}
      </div>
    </div>
  );
}

function NewGuardianFields({ idPrefix }: { idPrefix: string }) {
  const { register, formState } = useFormContext<GuardianEntryHost>();
  const errors = formState.errors.guardian;
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <div className="space-y-4 rounded-lg border border-line bg-surface p-3 sm:p-4">
      <p className="text-sm text-ink">
        No hay un apoderado con ese documento. Registra sus datos para crearlo.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id={id('first-name')} label="Nombres" error={errors?.firstName?.message}>
          {(c) => <Input {...c} {...register('guardian.firstName')} autoComplete="off" />}
        </FormField>
        <FormField id={id('last-name')} label="Apellidos" error={errors?.lastName?.message}>
          {(c) => <Input {...c} {...register('guardian.lastName')} autoComplete="off" />}
        </FormField>
        <FormField id={id('phone')} label="Celular" error={errors?.phone?.message}>
          {(c) => (
            <Input
              {...c}
              {...register('guardian.phone')}
              type="tel"
              inputMode="tel"
              autoComplete="off"
            />
          )}
        </FormField>
        <FormField
          id={id('email')}
          label="Correo electrónico"
          hint="Recibe los avisos de asistencia y es su usuario del portal."
          error={errors?.email?.message}
        >
          {(c) => (
            <Input
              {...c}
              {...register('guardian.email')}
              type="email"
              inputMode="email"
              autoComplete="off"
            />
          )}
        </FormField>
      </div>
      <FormField id={id('address')} label="Dirección" optional error={errors?.address?.message}>
        {(c) => <Input {...c} {...register('guardian.address')} autoComplete="off" />}
      </FormField>
      <div>
        <Checkbox {...register('guardian.notifyByEmail')} label="Enviar avisos por correo" />
        <Checkbox
          {...register('guardian.dataConsent')}
          aria-invalid={Boolean(errors?.dataConsent)}
          label="Autoriza el tratamiento de sus datos personales y los del alumno"
          hint="Obligatorio (Ley 29733). Confirma que el apoderado lo autorizó."
        />
        {errors?.dataConsent?.message ? (
          <p className="pb-2 text-sm font-medium text-danger">{errors.dataConsent.message}</p>
        ) : null}
        <Checkbox
          {...register('guardian.imageConsent')}
          label="Autoriza el uso de la foto del alumno"
          hint="Opcional. Sin esta autorización no se puede subir su foto."
        />
      </div>
    </div>
  );
}
