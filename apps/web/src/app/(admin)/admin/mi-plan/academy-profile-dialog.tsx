'use client';

import { type AcademyProfileDto, CUSTOMER_TYPES } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { Building2, Contact, UserRound } from 'lucide-react';
import { useEffect } from 'react';
import { type Path, useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { FormSection } from '@/components/ui/form-section';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';
import {
  ACADEMY_PROFILE_FIELDS,
  type AcademyProfileForm,
  type AcademyProfileFormData,
  academyProfileFormSchema,
  academyProfileFormValues,
  CUSTOMER_TYPE_HINTS,
  CUSTOMER_TYPE_LABELS,
  toAcademyProfilePayload,
} from '@/lib/subscription/academy-profile-form';
import { useSaveAcademyProfile } from '@/lib/subscription/subscription-api';

const CHECK_HINT = 'En «Dígito» va el número o letra que está después del guion en el DNI.';

/** Document row: type (people only), number and the DNI check character. */
function docGrid(withType: boolean, withCheck: boolean): string {
  if (withType && withCheck) return 'grid gap-4 sm:grid-cols-[11rem_1fr_6rem]';
  if (withType) return 'grid gap-4 sm:grid-cols-[11rem_1fr]';
  return 'grid gap-4 sm:max-w-xs';
}

/** F22 · "Datos de facturación y contrato" (B17, decisions 37–38). SYSTEM_ADMIN only. */
export function AcademyProfileDialog({
  open,
  profile,
  onClose,
  onSaved,
}: {
  open: boolean;
  profile: AcademyProfileDto | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const save = useSaveAcademyProfile();
  const form = useForm<AcademyProfileForm, unknown, AcademyProfileFormData>({
    resolver: zodResolver(academyProfileFormSchema),
    defaultValues: academyProfileFormValues(profile),
  });
  const { register, reset, watch, setError, formState } = form;
  const { reset: resetSave } = save;

  useEffect(() => {
    if (!open) return;
    reset(academyProfileFormValues(profile));
    resetSave();
  }, [open, profile, reset, resetSave]);

  const type = watch('customerType');
  const docType = watch('documentType');
  const repDocType = watch('representativeDocumentType');
  const person = type === 'PERSON';
  const company = type === 'COMPANY';
  const errors = formState.errors;
  const pending = save.isPending;

  const onSubmit = form.handleSubmit((data) => {
    save.mutate(toAcademyProfilePayload(data), {
      onSuccess: () =>
        onSaved(
          profile
            ? 'Se guardaron los datos de facturación y contrato.'
            : 'Se guardaron los datos de facturación y contrato. Ya puedes activar la licencia.',
        ),
      onError: (error) =>
        applyApiFieldErrors(error, setError, ACADEMY_PROFILE_FIELDS as Path<AcademyProfileForm>[]),
    });
  });

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      size="lg"
      title="Datos de facturación y contrato"
      description="Quien paga Acadexy a Gafda E.I.R.L. Con estos datos se emite el comprobante y se llenan los documentos legales."
      dismissible={!pending}
      footer={
        <>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="academy-profile-form" disabled={pending}>
            {pending ? <Spinner /> : null}
            Guardar datos
          </Button>
        </>
      }
    >
      <form id="academy-profile-form" noValidate onSubmit={onSubmit} className="space-y-6">
        {save.isError ? <Alert tone="error">{errorMessage(save.error)}</Alert> : null}
        {profile ? (
          <Alert tone="info">
            Si cambias el nombre, el documento, la dirección o el representante, tendrás que aceptar
            los documentos de nuevo (tienes 14 días).
          </Alert>
        ) : null}
        <FormSection title="Quién contrata" icon={company ? Building2 : UserRound}>
          <FormField
            id="profile-type"
            label="Tipo de cliente"
            hint={CUSTOMER_TYPE_HINTS[type]}
            error={errors.customerType?.message}
          >
            {(c) => (
              <Select {...c} {...register('customerType')}>
                {CUSTOMER_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {CUSTOMER_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
          <FormField
            id="profile-name"
            label={company ? 'Razón social' : 'Nombre completo'}
            error={errors.legalName?.message}
          >
            {(c) => <Input {...c} {...register('legalName')} maxLength={200} autoComplete="off" />}
          </FormField>
          <div className={docGrid(person, person && docType === 'DNI')}>
            {person ? (
              <FormField id="profile-doc-type" label="Documento">
                {(c) => (
                  <Select {...c} {...register('documentType')}>
                    <option value="DNI">DNI</option>
                    <option value="CE">Carné de extranjería</option>
                  </Select>
                )}
              </FormField>
            ) : null}
            <FormField
              id="profile-doc-number"
              label={person ? 'Número' : 'RUC'}
              hint={person && docType === 'DNI' ? CHECK_HINT : undefined}
              error={errors.documentNumber?.message}
            >
              {(c) => (
                <Input
                  {...c}
                  {...register('documentNumber')}
                  inputMode={person && docType === 'CE' ? 'text' : 'numeric'}
                  maxLength={14}
                  autoComplete="off"
                />
              )}
            </FormField>
            {person && docType === 'DNI' ? (
              <FormField
                id="profile-doc-check"
                label="Dígito"
                error={errors.documentCheck?.message}
              >
                {(c) => (
                  <Input {...c} {...register('documentCheck')} maxLength={1} autoComplete="off" />
                )}
              </FormField>
            ) : null}
          </div>
        </FormSection>

        {company ? (
          <FormSection
            title="Representante legal"
            icon={UserRound}
            description="Quien acepta los documentos en nombre de la empresa."
          >
            <FormField
              id="profile-rep-name"
              label="Nombre completo"
              error={errors.representativeName?.message}
            >
              {(c) => (
                <Input
                  {...c}
                  {...register('representativeName')}
                  maxLength={200}
                  autoComplete="off"
                />
              )}
            </FormField>
            <div className={docGrid(true, repDocType === 'DNI')}>
              <FormField id="profile-rep-doc-type" label="Documento">
                {(c) => (
                  <Select {...c} {...register('representativeDocumentType')}>
                    <option value="DNI">DNI</option>
                    <option value="CE">Carné de extranjería</option>
                  </Select>
                )}
              </FormField>
              <FormField
                id="profile-rep-doc-number"
                label="Número"
                hint={repDocType === 'DNI' ? CHECK_HINT : undefined}
                error={errors.representativeDocumentNumber?.message}
              >
                {(c) => (
                  <Input
                    {...c}
                    {...register('representativeDocumentNumber')}
                    inputMode={repDocType === 'CE' ? 'text' : 'numeric'}
                    maxLength={14}
                    autoComplete="off"
                  />
                )}
              </FormField>
              {repDocType === 'DNI' ? (
                <FormField
                  id="profile-rep-doc-check"
                  label="Dígito"
                  error={errors.representativeDocumentCheck?.message}
                >
                  {(c) => (
                    <Input
                      {...c}
                      {...register('representativeDocumentCheck')}
                      maxLength={1}
                      autoComplete="off"
                    />
                  )}
                </FormField>
              ) : null}
            </div>
          </FormSection>
        ) : null}

        <FormSection title="Dirección y contacto" icon={Contact}>
          <FormField
            id="profile-address"
            label={person ? 'Dirección' : 'Domicilio fiscal'}
            hint="Calle y número, distrito, provincia y departamento."
            error={errors.address?.message}
          >
            {(c) => <Input {...c} {...register('address')} maxLength={300} />}
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="profile-email"
              label="Correo"
              hint="Aquí llega la constancia de aceptación."
              error={errors.email?.message}
            >
              {(c) => (
                <Input
                  {...c}
                  {...register('email')}
                  type="email"
                  maxLength={160}
                  autoComplete="email"
                />
              )}
            </FormField>
            <FormField id="profile-phone" label="Teléfono" error={errors.phone?.message}>
              {(c) => (
                <Input
                  {...c}
                  {...register('phone')}
                  type="tel"
                  inputMode="tel"
                  maxLength={20}
                  autoComplete="tel"
                />
              )}
            </FormField>
          </div>
        </FormSection>
      </form>
    </Modal>
  );
}
