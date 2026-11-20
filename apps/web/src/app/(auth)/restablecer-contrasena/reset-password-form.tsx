'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { PasswordPolicyHint } from '@/components/password-policy-hint';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { PasswordInput } from '@/components/ui/password-input';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage, isApiError } from '@/lib/api/errors';
import { ROUTES } from '@/lib/auth/routes';
import { useResetPassword } from '@/lib/auth/session';
import {
  isResetTokenShape,
  type ResetPasswordFormValues,
  resetPasswordFormSchema,
} from '@/lib/validation/auth-forms';

export function ResetPasswordForm() {
  const params = useSearchParams();
  // Read once, then drop it from the address bar (history, screenshots, shared screens).
  const [token] = useState(() => params.get('token'));
  const reset = useResetPassword();
  const form = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordFormSchema),
    defaultValues: { newPassword: '', confirmPassword: '' },
  });
  const { errors } = form.formState;

  useEffect(() => {
    if (window.location.search) window.history.replaceState(null, '', ROUTES.resetPassword);
  }, []);

  const tokenInvalid =
    !isResetTokenShape(token) ||
    (isApiError(reset.error) && reset.error.code === 'INVALID_RESET_TOKEN');

  const onSubmit = form.handleSubmit((values) => {
    if (!isResetTokenShape(token)) return;
    reset.mutate({ token, newPassword: values.newPassword });
  });

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight text-heading">
          Crea una nueva contraseña
        </h1>
        <p className="text-muted">Al guardarla se cerrarán las sesiones abiertas de tu cuenta.</p>
      </div>

      {reset.isSuccess ? (
        <>
          <Alert tone="success">Tu contraseña se cambió. Ya puedes ingresar con ella.</Alert>
          <Button asChild size="lg" block>
            <Link href={ROUTES.login}>Ir a ingresar</Link>
          </Button>
        </>
      ) : tokenInvalid ? (
        <>
          <Alert tone="error">
            El enlace para restablecer la contraseña no es válido o ya venció. Solicita uno nuevo.
          </Alert>
          <Button asChild size="lg" block>
            <Link href={ROUTES.forgotPassword}>Solicitar un enlace nuevo</Link>
          </Button>
        </>
      ) : (
        <>
          {reset.error ? <Alert tone="error">{errorMessage(reset.error)}</Alert> : null}
          <form noValidate onSubmit={onSubmit} className="space-y-5">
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
            <Button type="submit" size="lg" block disabled={reset.isPending}>
              {reset.isPending ? <Spinner /> : null}
              Guardar contraseña
            </Button>
          </form>
        </>
      )}
    </div>
  );
}
