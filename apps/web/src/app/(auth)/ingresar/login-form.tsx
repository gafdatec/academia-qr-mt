'use client';

import { AUTH_POLICY } from '@alq/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage, isApiError } from '@/lib/api/errors';
import { postLoginPath, ROUTES } from '@/lib/auth/routes';
import { useLogin } from '@/lib/auth/session';
import { readSearchParam } from '@/lib/browser';
import { type LoginFormValues, loginFormSchema } from '@/lib/validation/auth-forms';

export function LoginForm() {
  const router = useRouter();
  const [cameBack, setCameBack] = useState(false);
  useEffect(() => setCameBack(readSearchParam('next') !== null), []);
  const login = useLogin();
  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: { username: '', password: '' },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => {
    login.mutate(values, {
      onSuccess: (me) => router.replace(postLoginPath(me, readSearchParam('next'))),
      onError: () => form.resetField('password'),
    });
  });

  const badCredentials = isApiError(login.error) && login.error.code === 'INVALID_CREDENTIALS';

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight text-heading">Ingresa a tu cuenta</h1>
        <p className="text-muted">
          Usa tu correo electrónico. Si eres alumno, usa tu número de documento.
        </p>
      </div>

      {cameBack && !login.error ? <Alert tone="info">Ingresa para continuar.</Alert> : null}
      {login.error ? (
        <Alert tone="error">
          <p>{errorMessage(login.error)}</p>
          {badCredentials ? (
            <p>
              Después de {AUTH_POLICY.maxFailedLogins} intentos fallidos seguidos, la cuenta se
              bloquea {AUTH_POLICY.lockMinutes} minutos.
            </p>
          ) : null}
        </Alert>
      ) : null}

      <form noValidate onSubmit={onSubmit} className="space-y-5">
        <FormField id="username" label="Usuario" error={errors.username?.message}>
          {(control) => (
            <Input
              {...control}
              {...form.register('username')}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="correo@ejemplo.com o DNI"
            />
          )}
        </FormField>

        <FormField id="password" label="Contraseña" error={errors.password?.message}>
          {(control) => (
            <PasswordInput
              {...control}
              {...form.register('password')}
              autoComplete="current-password"
            />
          )}
        </FormField>

        <Button type="submit" size="lg" block disabled={login.isPending}>
          {login.isPending ? <Spinner /> : null}
          {login.isPending ? 'Ingresando…' : 'Ingresar'}
        </Button>
      </form>

      <Button asChild variant="link">
        <Link href={ROUTES.forgotPassword}>¿Olvidaste tu contraseña?</Link>
      </Button>
    </div>
  );
}
