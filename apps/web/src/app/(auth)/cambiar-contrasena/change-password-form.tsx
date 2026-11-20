'use client';

import type { MeResponse } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { PasswordPolicyHint } from '@/components/password-policy-hint';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { PasswordInput } from '@/components/ui/password-input';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage, isApiError } from '@/lib/api/errors';
import { AuthGate } from '@/lib/auth/auth-gate';
import { homeForRole, safeNextPath } from '@/lib/auth/routes';
import { useChangePassword, useLogout } from '@/lib/auth/session';
import { readSearchParam } from '@/lib/browser';
import {
  type ChangePasswordFormValues,
  changePasswordFormSchema,
} from '@/lib/validation/auth-forms';

export function ChangePasswordForm({ me }: { me: MeResponse }) {
  const router = useRouter();
  const change = useChangePassword();
  const logout = useLogout();
  const form = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordFormSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => {
    change.mutate(
      { currentPassword: values.currentPassword, newPassword: values.newPassword },
      {
        onSuccess: () =>
          router.replace(safeNextPath(readSearchParam('next'), me.role) ?? homeForRole(me.role)),
        onError: (error) => {
          if (isApiError(error) && error.code === 'INVALID_CREDENTIALS') {
            form.setError('currentPassword', { message: 'La contraseña actual no es correcta.' });
          }
        },
      },
    );
  });

  const wrongCurrent = isApiError(change.error) && change.error.code === 'INVALID_CREDENTIALS';

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight text-heading">
          {me.mustChangePassword ? 'Crea tu contraseña' : 'Cambia tu contraseña'}
        </h1>
        <p className="text-muted">
          {me.mustChangePassword
            ? `Hola, ${me.firstName}. Antes de continuar, reemplaza la contraseña temporal que te entregaron.`
            : 'Al guardarla se cerrarán tus sesiones en otros dispositivos.'}
        </p>
      </div>

      {change.error && !wrongCurrent ? (
        <Alert tone="error">{errorMessage(change.error)}</Alert>
      ) : null}

      <form noValidate onSubmit={onSubmit} className="space-y-5">
        {/* Lets password managers save the new password under the right account. */}
        <input type="hidden" autoComplete="username" value={me.username} readOnly />
        <FormField
          id="currentPassword"
          label={me.mustChangePassword ? 'Contraseña temporal' : 'Contraseña actual'}
          error={errors.currentPassword?.message}
        >
          {(control) => (
            <PasswordInput
              {...control}
              {...form.register('currentPassword')}
              autoComplete="current-password"
            />
          )}
        </FormField>
        <FormField
          id="newPassword"
          label="Nueva contraseña"
          hint={<PasswordPolicyHint />}
          error={errors.newPassword?.message}
        >
          {(control) => (
            <PasswordInput
              {...control}
              {...form.register('newPassword')}
              autoComplete="new-password"
            />
          )}
        </FormField>
        <FormField
          id="confirmPassword"
          label="Repite la nueva contraseña"
          error={errors.confirmPassword?.message}
        >
          {(control) => (
            <PasswordInput
              {...control}
              {...form.register('confirmPassword')}
              autoComplete="new-password"
            />
          )}
        </FormField>
        <Button type="submit" size="lg" block disabled={change.isPending}>
          {change.isPending ? <Spinner /> : null}
          Guardar contraseña
        </Button>
      </form>

      {me.mustChangePassword ? (
        <Button variant="link" onClick={() => logout.mutate()} disabled={logout.isPending}>
          Cerrar sesión
        </Button>
      ) : (
        <Button variant="link" onClick={() => router.back()}>
          Volver
        </Button>
      )}
    </div>
  );
}

/** Needs a session (any role), including one that still has to change its password. */
export function ChangePasswordScreen() {
  return <AuthGate target="password-change">{(me) => <ChangePasswordForm me={me} />}</AuthGate>;
}
