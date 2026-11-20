'use client';

import { type SiteDto, STAFF_ROLES } from '@alq/shared';
import { Controller, type UseFormReturn, useWatch } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { ROLE_LABELS } from '@/lib/auth/routes';
import type { UserFormData, UserFormInput } from '@/lib/users/user-form';

type UserForm = UseFormReturn<UserFormInput, unknown, UserFormData>;

const ROLE_HINTS: Record<(typeof STAFF_ROLES)[number], string> = {
  SYSTEM_ADMIN: 'Acceso total: crea locales y usuarios.',
  GENERAL_ADMIN: 'Consulta todos los locales; no modifica datos.',
  SITE_ADMIN: 'Gestiona alumnos, asistencia y pagos de sus locales.',
};

/** Site checkboxes for a SITE_ADMIN (deleted sites never appear: the API rejects them). */
function SitePicker({
  form,
  sites,
  loading,
  error,
}: {
  form: UserForm;
  sites: SiteDto[] | undefined;
  loading: boolean;
  error: unknown;
}) {
  const message = form.formState.errors.siteIds?.message;
  if (loading) return <Spinner label="Cargando locales" />;
  if (error) return <Alert tone="error">{errorMessage(error)}</Alert>;
  if (!sites || sites.length === 0) {
    return <Alert tone="info">Primero crea un local en la sección Locales.</Alert>;
  }
  return (
    <fieldset aria-describedby={message ? 'user-sites-error' : undefined} className="space-y-1">
      <legend className="text-sm font-semibold text-ink">Locales a cargo</legend>
      <Controller
        control={form.control}
        name="siteIds"
        render={({ field }) => (
          <div className="grid gap-x-4 sm:grid-cols-2">
            {sites.map((site) => (
              <Checkbox
                key={site.id}
                checked={field.value.includes(site.id)}
                onChange={(event) =>
                  field.onChange(
                    event.target.checked
                      ? [...field.value, site.id]
                      : field.value.filter((id) => id !== site.id),
                  )
                }
                label={`${site.code} · ${site.name}`}
                hint={site.status === 'INACTIVE' ? 'Inactivo' : undefined}
              />
            ))}
          </div>
        )}
      />
      {message ? (
        <p id="user-sites-error" className="text-sm font-medium text-danger">
          {message}
        </p>
      ) : null}
    </fieldset>
  );
}

export function UserFormFields({
  form,
  mode,
  self,
  sites,
}: {
  form: UserForm;
  mode: 'create' | 'edit';
  /** Editing one's own account: role, status and sites are not editable (API rule). */
  self: boolean;
  sites: { data: SiteDto[] | undefined; loading: boolean; error: unknown };
}) {
  const { register } = form;
  const { errors } = form.formState;
  const role = useWatch({ control: form.control, name: 'role' });

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="user-first-name" label="Nombres" error={errors.firstName?.message}>
          {(c) => <Input {...c} {...register('firstName')} autoComplete="off" />}
        </FormField>
        <FormField id="user-last-name" label="Apellidos" error={errors.lastName?.message}>
          {(c) => <Input {...c} {...register('lastName')} autoComplete="off" />}
        </FormField>
      </div>
      <FormField
        id="user-email"
        label="Correo electrónico"
        hint="Es su usuario para ingresar."
        error={errors.email?.message}
      >
        {(c) => (
          <Input {...c} {...register('email')} type="email" inputMode="email" autoComplete="off" />
        )}
      </FormField>
      <FormField id="user-phone" label="Celular" optional error={errors.phone?.message}>
        {(c) => (
          <Input {...c} {...register('phone')} type="tel" inputMode="tel" autoComplete="off" />
        )}
      </FormField>
      {self ? (
        <Alert tone="info">
          Es tu cuenta: puedes cambiar tus datos, pero no tu rol ({ROLE_LABELS[role]}), estado ni
          locales.
        </Alert>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="user-role"
              label="Rol"
              hint={ROLE_HINTS[role]}
              error={errors.role?.message}
            >
              {(c) => (
                <Select {...c} {...register('role')}>
                  {STAFF_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </Select>
              )}
            </FormField>
            {mode === 'edit' ? (
              <FormField
                id="user-status"
                label="Estado"
                hint="Desactivar cierra sus sesiones al instante."
                error={errors.status?.message}
              >
                {(c) => (
                  <Select {...c} {...register('status')}>
                    <option value="ACTIVE">Activo</option>
                    <option value="INACTIVE">Inactivo</option>
                  </Select>
                )}
              </FormField>
            ) : null}
          </div>
          {role === 'SITE_ADMIN' ? (
            <SitePicker
              form={form}
              sites={sites.data}
              loading={sites.loading}
              error={sites.error}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
