'use client';

import { AUTH_POLICY } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api/errors';
import { ROUTES } from '@/lib/auth/routes';
import { useForgotPassword } from '@/lib/auth/session';
import {
  type ForgotPasswordFormValues,
  forgotPasswordFormSchema,
} from '@/lib/validation/auth-forms';

export function ForgotPasswordForm() {
  const forgot = useForgotPassword();
  const form = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordFormSchema),
    defaultValues: { email: '' },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => forgot.mutate(values));

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight text-heading">Recupera tu contraseña</h1>
        <p className="text-muted">
          Escribe el correo de tu cuenta y te enviaremos un enlace para crear una nueva contraseña.
        </p>
      </div>

      {forgot.isSuccess ? (
        // Same answer whether the account exists or not (the API always returns 202).
        <Alert tone="success">
          <p>
            Si el correo pertenece a una cuenta, recibirás un enlace en unos minutos. El enlace
            vence en {AUTH_POLICY.passwordResetTtlMinutes} minutos.
          </p>
          <p>
            Si eres alumno y no tienes correo, pide a tu apoderado o al local que la restablezca.
          </p>
        </Alert>
      ) : (
        <>
          {forgot.error ? <Alert tone="error">{errorMessage(forgot.error)}</Alert> : null}
          <form noValidate onSubmit={onSubmit} className="space-y-5">
            <FormField id="email" label="Correo electrónico" error={errors.email?.message}>
              {(control) => (
                <Input
                  {...control}
                  {...form.register('email')}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                />
              )}
            </FormField>
            <Button type="submit" size="lg" block disabled={forgot.isPending}>
              {forgot.isPending ? <Spinner /> : null}
              Enviar enlace
            </Button>
          </form>
        </>
      )}

      <Button asChild variant="link">
        <Link href={ROUTES.login}>Volver a ingresar</Link>
      </Button>
    </div>
  );
}
