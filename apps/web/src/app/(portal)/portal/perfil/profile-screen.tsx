'use client';

import type { GuardianDto } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { KeyRound } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { ROUTES } from '@/lib/auth/routes';
import { useSession } from '@/lib/auth/session-context';
import { applyApiFieldErrors } from '@/lib/forms/api-field-errors';
import { DOCUMENT_TYPE_SHORT, fullName, RELATIONSHIP_LABELS } from '@/lib/people/labels';
import { useMyProfile, useUpdateMyProfile } from '@/lib/portal/portal-api';
import {
  type ProfileFormData,
  type ProfileFormInput,
  profileFormSchema,
  profileValues,
  toProfilePatch,
} from '@/lib/portal/profile-form';
import { childHref, PORTAL_HREF } from '@/lib/portal/routes';
import { ProfileConsents } from './profile-consents';

const FIELDS = ['phone', 'address', 'notifyByEmail'] as const;

/** `/portal/perfil`: the guardian's own data (B6 `GET|PATCH /guardians/me`). */
export function ProfileScreen() {
  const me = useSession();
  const isGuardian = me.role === 'GUARDIAN';
  const profile = useMyProfile(isGuardian);
  const [notice, setNotice] = useState<string | null>(null);

  if (!isGuardian) {
    return (
      <Alert tone="info">
        <p>
          Tus datos los administra la academia. Si hay algo que corregir, avisa en tu local.{' '}
          <Link href={PORTAL_HREF} className="font-semibold underline">
            Volver al inicio
          </Link>
        </p>
      </Alert>
    );
  }
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight text-heading sm:text-3xl">Mi perfil</h1>
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {profile.isPending ? (
        <Spinner label="Cargando tu perfil" />
      ) : profile.isError ? (
        <Alert tone="error">
          <p>{errorMessage(profile.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => profile.refetch()}>
            Reintentar
          </Button>
        </Alert>
      ) : (
        // F19: two columns on PC (row by row: data | contact, consents | password).
        <div className="space-y-6 xl:grid xl:grid-cols-2 xl:items-start xl:gap-6 xl:space-y-0">
          <Identity guardian={profile.data} />
          <ContactForm
            // a saved profile re-seeds the form with what the server kept
            key={profile.data.updatedAt}
            guardian={profile.data}
            onDone={setNotice}
          />
          <ProfileConsents guardian={profile.data} onDone={setNotice} />
          <section
            data-tour="portal-profile-password"
            className="space-y-3 rounded-xl border border-line bg-surface p-4 sm:p-5"
          >
            <h2 className="text-lg font-bold text-heading">Contraseña</h2>
            <Button asChild variant="secondary">
              <Link href={`${ROUTES.changePassword}?next=${encodeURIComponent('/portal/perfil')}`}>
                <KeyRound aria-hidden="true" />
                Cambiar contraseña
              </Link>
            </Button>
          </section>
        </div>
      )}
    </div>
  );
}

function Identity({ guardian }: { guardian: GuardianDto }) {
  return (
    <section
      data-tour="portal-profile-data"
      className="space-y-3 rounded-xl border border-line bg-surface p-4 sm:p-5"
    >
      <h2 className="text-lg font-bold text-heading">Mis datos</h2>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <Item label="Nombre">{fullName(guardian)}</Item>
        <Item label="Documento">
          {DOCUMENT_TYPE_SHORT[guardian.documentType]} {guardian.documentNumber}
        </Item>
        <Item label="Correo (tu usuario para ingresar)">{guardian.email}</Item>
      </dl>
      <p className="text-sm text-muted">
        Para corregir tu nombre, documento o correo, pídelo en la academia.
      </p>
      {guardian.children.length > 0 ? (
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-heading">Alumnos a tu cargo</h3>
          <ul className="text-sm">
            {guardian.children.map((child) => (
              <li key={child.studentId}>
                <Link
                  href={childHref(child.studentId)}
                  className="inline-flex min-h-11 items-center font-semibold text-accent underline underline-offset-2"
                >
                  {fullName(child)}
                </Link>{' '}
                <span className="text-muted">
                  · {RELATIONSHIP_LABELS[child.relationship]}
                  {child.isPrimary ? ' · apoderado principal' : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-xs font-semibold text-muted uppercase">{label}</dt>
      <dd className="font-semibold break-words text-ink">{children}</dd>
    </div>
  );
}

function ContactForm({
  guardian,
  onDone,
}: {
  guardian: GuardianDto;
  onDone: (message: string | null) => void;
}) {
  const update = useUpdateMyProfile();
  const form = useForm<ProfileFormInput, unknown, ProfileFormData>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: profileValues(guardian),
  });
  const { errors } = form.formState;
  const [unchanged, setUnchanged] = useState(false);

  const onSubmit = form.handleSubmit((data) => {
    onDone(null);
    const patch = toProfilePatch(guardian, data);
    if (Object.keys(patch).length === 0) {
      setUnchanged(true);
      return;
    }
    setUnchanged(false);
    update.mutate(patch, {
      onSuccess: () => onDone('Se guardaron tus datos de contacto.'),
      onError: (error) => applyApiFieldErrors(error, form.setError, FIELDS),
    });
  });

  return (
    <section
      data-tour="portal-profile-contact"
      className="rounded-xl border border-line bg-surface p-4 sm:p-5"
    >
      <form noValidate onSubmit={onSubmit} className="space-y-4">
        <h2 className="text-lg font-bold text-heading">Contacto</h2>
        {update.error ? <Alert tone="error">{errorMessage(update.error)}</Alert> : null}
        {unchanged ? <Alert tone="info">No hay cambios por guardar.</Alert> : null}
        <FormField
          id="profile-phone"
          label="Celular"
          hint="La academia te llama o escribe a este número."
          error={errors.phone?.message}
        >
          {(c) => (
            <Input
              {...c}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              {...form.register('phone')}
            />
          )}
        </FormField>
        <FormField id="profile-address" label="Dirección" optional error={errors.address?.message}>
          {(c) => (
            <Input
              {...c}
              autoComplete="street-address"
              maxLength={200}
              {...form.register('address')}
            />
          )}
        </FormField>
        <Checkbox
          label="Recibir comunicados de la academia por correo"
          hint={`Comunicados generales a ${guardian.email}. El aviso diario de asistencia llega al apoderado principal aunque desactives esta opción; los avisos de pagos y cuotas se ven en Notificaciones.`}
          {...form.register('notifyByEmail')}
        />
        <Button type="submit" disabled={update.isPending}>
          {update.isPending ? <Spinner /> : null}
          Guardar cambios
        </Button>
      </form>
    </section>
  );
}
